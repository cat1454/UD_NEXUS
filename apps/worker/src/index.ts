// Tiến trình Worker: hàng đợi BullMQ cho hẹn giờ công bố, hết hạn tự động và Outbox.
// Hàng đợi, hẹn giờ và quét bù khi khởi động từ T-031; Outbox thêm ở T-032.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { ConfigError, describeListenError, readPort, readRedisUrl } from "@ud-nexus/core";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";

import { readDatabaseUrl } from "./config";
import { SWEEP_EVERY_MS, SWEEP_JOB, createDropSessionJobs } from "./drop/session-jobs";
import { createJobRegistry, type JobDefinition } from "./job-registry";
import { createJobRuntime, type JobRuntime } from "./job-runtime";
import { consoleLogger } from "./logger";
import { runStartupSweeps, type StartupSweep } from "./startup-sweep";

const DEFAULT_HEALTH_PORT = 4002;
// Mặc định chỉ nghe trên máy cục bộ; Docker Compose (T-009) đặt BIND_HOST=0.0.0.0.
const DEFAULT_BIND_HOST = "127.0.0.1";
// Quá thời hạn này mà chưa đóng xong thì thoát cưỡng bức (Docker gửi SIGKILL sau 10 giây).
const SHUTDOWN_TIMEOUT_MS = 8_000;

// Cổng nội bộ chỉ để Docker/giám sát kiểm tra tiến trình còn sống (API-130).
function handleHealth(req: IncomingMessage, res: ServerResponse): void {
  if (req.method === "GET" && req.url === "/health/live") {
    res.writeHead(200, { "Content-Type": "application/json" }).end('{"status":"ok"}');
    return;
  }
  res.writeHead(404, { "Content-Type": "application/json" }).end('{"statusCode":404}');
}

function main(): void {
  const port = readPort(process.env, "WORKER_HEALTH_PORT", DEFAULT_HEALTH_PORT);
  const host = process.env.BIND_HOST?.trim() || DEFAULT_BIND_HOST;
  const redisUrl = readRedisUrl(process.env);
  const prisma = createPrismaClient(readDatabaseUrl(process.env));

  // Hàng đợi chỉ có sau khi tạo runtime, nên job cần hàng đợi lấy qua hàm.
  const holder: { runtime?: JobRuntime } = {};
  const queue = () => {
    if (holder.runtime === undefined) throw new Error("Hàng đợi chưa sẵn sàng");
    return holder.runtime.queue;
  };
  const drop = createDropSessionJobs({ prisma: () => prisma, queue, logger: consoleLogger });
  // Task nghiệp vụ thêm job và quét bù của mình vào hai danh sách này (T-065, T-086).
  const jobs: readonly JobDefinition<unknown>[] = [...drop.jobs];
  const startupSweeps: readonly StartupSweep[] = [drop.startupSweep];

  const runtime = createJobRuntime({
    redisUrl,
    registry: createJobRegistry(jobs),
    logger: consoleLogger,
  });
  holder.runtime = runtime;
  // Không bao giờ ném: quét bù lỗi chỉ ghi log để Worker vẫn chạy các job đã có trong Redis.
  void runStartupSweeps(startupSweeps, { queue: runtime.queue }, consoleLogger);
  // Phiên mới tạo khi Worker đang chạy được hẹn ở lượt quét kế tiếp (tối đa 1 phút).
  runtime.queue
    .upsertJobScheduler(SWEEP_JOB, { every: SWEEP_EVERY_MS }, { name: SWEEP_JOB, data: {} })
    .catch((error: unknown) =>
      consoleLogger.error("[worker] Không đặt được lịch quét phiên", error),
    );

  const healthServer = createServer(handleHealth);
  // Lỗi mở cổng xảy ra bất đồng bộ nên không đi qua try/catch quanh main().
  healthServer.once("error", (error: NodeJS.ErrnoException) => {
    fail(describeListenError(error, "WORKER_HEALTH_PORT", port) ?? error);
  });
  healthServer.listen(port, host, () => {
    console.info(`[worker] Đang chạy, health check tại http://${host}:${port}/health/live`);
  });

  let isShuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.info(`[worker] Nhận ${signal}, dừng tiến trình...`);
    setTimeout(() => {
      console.error("[worker] Đóng quá thời hạn, thoát cưỡng bức");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();
    void closeAll(runtime, prisma, healthServer).then((isClean) => process.exit(isClean ? 0 : 1));
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

/**
 * Đóng hàng đợi trước (Worker chờ job đang chạy xong), rồi mới đóng health server. Job chạy quá
 * SHUTDOWN_TIMEOUT_MS bị cắt khi thoát cưỡng bức; BullMQ coi là job treo (stalled) và chạy lại sau
 * khoảng lockDuration (30 giây). Job bị cắt quá maxStalledCount (mặc định 1) lần thì chuyển thất bại
 * mà không qua thử lại, nên handler nặng cần chia nhỏ hoặc chạy dưới 8 giây.
 */
async function closeAll(
  runtime: JobRuntime,
  prisma: PrismaClient,
  healthServer: Server,
): Promise<boolean> {
  let isClean = true;
  try {
    await runtime.close();
  } catch (error) {
    isClean = false;
    console.error("[worker] Lỗi khi đóng hàng đợi BullMQ", error);
  }
  try {
    await prisma.$disconnect();
  } catch (error) {
    isClean = false;
    console.error("[worker] Lỗi khi đóng kết nối CSDL", error);
  }
  await new Promise<void>((resolve) => {
    healthServer.close((error) => {
      // Tín hiệu dừng đến trước khi server kịp mở cổng thì không có gì để đóng.
      if (error && (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING") {
        isClean = false;
        console.error("[worker] Lỗi khi đóng health server", error);
      }
      resolve();
    });
    healthServer.closeAllConnections();
  });
  return isClean;
}

process.on("unhandledRejection", (reason) => {
  console.error("[worker] Promise bị từ chối mà không được xử lý", reason);
  process.exit(1);
});

/** Dừng tiến trình với thông báo rõ ràng; ConfigError in kèm cách khắc phục. */
function fail(error: unknown): never {
  if (error instanceof ConfigError) {
    console.error(`[worker] ${error.message}\nCách khắc phục: ${error.hint}`);
  } else {
    console.error("[worker] Không khởi động được", error);
  }
  process.exit(1);
}

try {
  main();
} catch (error) {
  fail(error);
}
