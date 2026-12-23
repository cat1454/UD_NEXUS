// Tiến trình Realtime: Socket.IO cho Phiên ghép đội ẩn danh, kênh kết nối và thông báo.
// Khung từ T-008; Redis adapter và xác thực cookie phiên khi bắt tay từ T-030 (xem server.ts); phòng
// thảo luận trên namespace /drop từ T-070 (xem drop/).
import cluster from "node:cluster";

import {
  checkReadiness,
  ConfigError,
  createJsonLogger,
  describeListenError,
  readOrigin,
  readPort,
  readLogHmacKey,
  readRedisUrl,
  withSingleFlight,
} from "@ud-nexus/core";
import { createPrismaClient } from "@ud-nexus/db";
import { Redis } from "ioredis";

import { readDatabaseUrl, readDbPoolMax, readProcessCount } from "./config";
import { createAdapterRegistry } from "./connections/adapter";
import { createFeedChannelAdapter } from "./connections/feed-adapter";
import { createSavedConnectionAdapter } from "./connections/saved-adapter";
import { createPrismaDropStore } from "./drop/store";
import { createPrismaEditorStore } from "./editor/store";
import { createRealtimeServer } from "./server";
import { createPrismaSessionLookup } from "./session-lookup";
import { WORKER_LISTENING, superviseProcesses } from "./supervisor";

const DEFAULT_PORT = 4001;
const DEV_WEB_ORIGIN = "http://localhost:3000";
// Mặc định chỉ nghe trên máy cục bộ; Docker Compose (T-009) đặt BIND_HOST=0.0.0.0.
const DEFAULT_BIND_HOST = "127.0.0.1";
// Quá thời hạn này mà chưa đóng xong thì thoát cưỡng bức (Docker gửi SIGKILL sau 10 giây).
const SHUTDOWN_TIMEOUT_MS = 8_000;
// Hàng chờ kết nối của hệ điều hành. Mặc định 511 của Node tràn khi hàng nghìn client nối lại cùng lúc:
// gói SYN bị bỏ và client chờ 1, 3, 7 rồi 15 giây. Linux giới hạn thêm bằng net.core.somaxconn (4096).
const LISTEN_BACKLOG = 4096;

// Mọi log của tiến trình là một dòng JSON, cùng định dạng với log kết nối (T-082).
let logRefKey: string | undefined;
const log = createJsonLogger("realtime", console, undefined, () => logRefKey);

function main(): void {
  const port = readPort(process.env, "REALTIME_PORT", DEFAULT_PORT);
  const host = process.env.BIND_HOST?.trim() || DEFAULT_BIND_HOST;
  // Production bắt buộc đặt WEB_ORIGIN; server.ts dùng cho CORS và kiểm tra header Origin khi bắt tay.
  const webOrigin = readOrigin(process.env, "WEB_ORIGIN", DEV_WEB_ORIGIN);
  const redisUrl = readRedisUrl(process.env);
  // Thiếu khóa thì log bỏ định danh người dùng (không dừng tiến trình); khóa quá ngắn là lỗi cấu hình.
  const logHmacKey = readLogHmacKey(process.env);
  logRefKey = logHmacKey;
  if (logHmacKey === undefined && process.env.NODE_ENV === "production") {
    log.warn("LOG_HMAC_KEY chưa đặt: log không ghi định danh người dùng.");
  }
  const prisma = createPrismaClient(readDatabaseUrl(process.env), process.env, {
    maxConnections: readDbPoolMax(process.env),
    usePreparedStatements: true,
  });

  // Mất kết nối Redis thì ioredis tự thử lại; chỉ ghi log để tiến trình không chết vì sự kiện "error".
  const pubClient = new Redis(redisUrl);
  const subClient = pubClient.duplicate();
  for (const [name, client] of [
    ["pub", pubClient],
    ["sub", subClient],
  ] as const) {
    client.on("error", (error: Error) => {
      log.error(`[realtime] Lỗi kết nối Redis (${name})`, error);
    });
  }

  let isShuttingDown = false;
  // API-131: tra phiên cần CSDL, phát sự kiện giữa các tiến trình cần cả hai kết nối Redis.
  // Mỗi phụ thuộc chỉ một truy vấn đang chờ, CSDL treo không làm cạn pool (withSingleFlight).
  const readinessChecks = {
    db: withSingleFlight(() => prisma.$queryRaw`SELECT 1`),
    redis: withSingleFlight(async () => {
      await pubClient.ping();
      if (subClient.status !== "ready") throw new Error(`Redis sub: ${subClient.status}`);
    }),
  };
  const readiness = () => checkReadiness(readinessChecks, { isShuttingDown });

  const { httpServer, close } = createRealtimeServer({
    webOrigin,
    ...createPrismaSessionLookup(prisma),
    dropStore: createPrismaDropStore(prisma),
    editorStore: createPrismaEditorStore(prisma),
    connectionAdapters: createAdapterRegistry([
      createFeedChannelAdapter(prisma, pubClient),
      createSavedConnectionAdapter({ prisma, redis: pubClient }),
    ]),
    pubClient,
    subClient,
    logger: log,
    logHmacKey,
    readiness,
  });

  // Lỗi mở cổng xảy ra bất đồng bộ nên không đi qua try/catch quanh main().
  httpServer.once("error", (error: NodeJS.ErrnoException) => {
    fail(describeListenError(error, "REALTIME_PORT", port) ?? error);
  });
  // Trên Linux mỗi tiến trình tự nghe cổng và nhân hệ điều hành chia kết nối, nhanh hơn chuyển từng
  // socket qua tiến trình chính. Hệ khác không có reusePort nên để cluster chia lần lượt.
  const isSharedByKernel = cluster.isWorker && process.platform === "linux";
  const sharing = isSharedByKernel ? { reusePort: true, exclusive: true } : {};
  httpServer.listen({ port, host, backlog: LISTEN_BACKLOG, ...sharing }, () => {
    process.send?.(WORKER_LISTENING);
    log.info(`[realtime] Socket.IO đang chạy tại http://${host}:${port}`);
  });

  const shutdown = (signal: NodeJS.Signals): void => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    log.info(`[realtime] Nhận ${signal}, đóng kết nối...`);
    setTimeout(() => {
      log.error("[realtime] Đóng quá thời hạn, thoát cưỡng bức");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();
    // close() ngắt mọi socket rồi đóng luôn httpServer; sau đó mới đóng Redis và CSDL.
    close()
      .catch((closeError: unknown) => {
        log.error("[realtime] Lỗi khi đóng máy chủ", closeError);
        process.exitCode = 1;
      })
      .then(() => Promise.all([pubClient.quit(), subClient.quit(), prisma.$disconnect()]))
      .then(
        () => process.exit(process.exitCode ?? 0),
        (error: unknown) => {
          log.error("[realtime] Lỗi khi đóng Redis hoặc CSDL", error);
          process.exit(1);
        },
      );
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

process.on("unhandledRejection", (reason) => {
  log.error("[realtime] Promise bị từ chối mà không được xử lý", reason);
  process.exit(1);
});

/** Dừng tiến trình với thông báo rõ ràng; ConfigError in kèm cách khắc phục. */
function fail(error: unknown): never {
  if (error instanceof ConfigError) {
    log.error(`[realtime] ${error.message} Cách khắc phục: ${error.hint}`);
  } else {
    log.error("[realtime] Không khởi động được", error);
  }
  process.exit(1);
}

try {
  const processes = readProcessCount(process.env);
  if (processes > 1 && cluster.isPrimary) superviseProcesses(cluster, processes, log);
  else main();
} catch (error) {
  fail(error);
}
