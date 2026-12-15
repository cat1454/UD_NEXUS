// Tiến trình Realtime: Socket.IO cho Phiên ghép đội ẩn danh, kênh kết nối và thông báo.
// Khung từ T-008; Redis adapter và xác thực cookie phiên khi bắt tay từ T-030 (xem server.ts); phòng
// thảo luận trên namespace /drop từ T-070 (xem drop/).
import {
  checkReadiness,
  ConfigError,
  describeListenError,
  readOrigin,
  readPort,
  readRedisUrl,
  withSingleFlight,
} from "@ud-nexus/core";
import { createPrismaClient } from "@ud-nexus/db";
import { Redis } from "ioredis";

import { readDatabaseUrl } from "./config";
import { createAdapterRegistry } from "./connections/adapter";
import { createFeedChannelAdapter } from "./connections/feed-adapter";
import { createPrismaDropStore } from "./drop/store";
import { createRealtimeServer } from "./server";
import { createPrismaSessionLookup } from "./session-lookup";

const DEFAULT_PORT = 4001;
const DEV_WEB_ORIGIN = "http://localhost:3000";
// Mặc định chỉ nghe trên máy cục bộ; Docker Compose (T-009) đặt BIND_HOST=0.0.0.0.
const DEFAULT_BIND_HOST = "127.0.0.1";
// Quá thời hạn này mà chưa đóng xong thì thoát cưỡng bức (Docker gửi SIGKILL sau 10 giây).
const SHUTDOWN_TIMEOUT_MS = 8_000;

function main(): void {
  const port = readPort(process.env, "REALTIME_PORT", DEFAULT_PORT);
  const host = process.env.BIND_HOST?.trim() || DEFAULT_BIND_HOST;
  // Production bắt buộc đặt WEB_ORIGIN; server.ts dùng cho CORS và kiểm tra header Origin khi bắt tay.
  const webOrigin = readOrigin(process.env, "WEB_ORIGIN", DEV_WEB_ORIGIN);
  const redisUrl = readRedisUrl(process.env);
  const prisma = createPrismaClient(readDatabaseUrl(process.env));

  // Mất kết nối Redis thì ioredis tự thử lại; chỉ ghi log để tiến trình không chết vì sự kiện "error".
  const pubClient = new Redis(redisUrl);
  const subClient = pubClient.duplicate();
  for (const [name, client] of [
    ["pub", pubClient],
    ["sub", subClient],
  ] as const) {
    client.on("error", (error: Error) => {
      console.error(`[realtime] Lỗi kết nối Redis (${name}): ${error.message}`);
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
    // Kênh SAVED đăng ký adapter của mình tại đây khi T-100 hoàn tất.
    connectionAdapters: createAdapterRegistry([createFeedChannelAdapter(prisma, pubClient)]),
    pubClient,
    subClient,
    logger: console,
    readiness,
  });

  // Lỗi mở cổng xảy ra bất đồng bộ nên không đi qua try/catch quanh main().
  httpServer.once("error", (error: NodeJS.ErrnoException) => {
    fail(describeListenError(error, "REALTIME_PORT", port) ?? error);
  });
  httpServer.listen(port, host, () => {
    console.info(`[realtime] Socket.IO đang chạy tại http://${host}:${port}`);
  });

  const shutdown = (signal: NodeJS.Signals): void => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.info(`[realtime] Nhận ${signal}, đóng kết nối...`);
    setTimeout(() => {
      console.error("[realtime] Đóng quá thời hạn, thoát cưỡng bức");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();
    // close() ngắt mọi socket rồi đóng luôn httpServer; sau đó mới đóng Redis và CSDL.
    close()
      .catch((closeError: unknown) => {
        console.error("[realtime] Lỗi khi đóng máy chủ", closeError);
        process.exitCode = 1;
      })
      .then(() => Promise.all([pubClient.quit(), subClient.quit(), prisma.$disconnect()]))
      .then(
        () => process.exit(process.exitCode ?? 0),
        (error: unknown) => {
          console.error("[realtime] Lỗi khi đóng Redis hoặc CSDL", error);
          process.exit(1);
        },
      );
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

process.on("unhandledRejection", (reason) => {
  console.error("[realtime] Promise bị từ chối mà không được xử lý", reason);
  process.exit(1);
});

/** Dừng tiến trình với thông báo rõ ràng; ConfigError in kèm cách khắc phục. */
function fail(error: unknown): never {
  if (error instanceof ConfigError) {
    console.error(`[realtime] ${error.message}\nCách khắc phục: ${error.hint}`);
  } else {
    console.error("[realtime] Không khởi động được", error);
  }
  process.exit(1);
}

try {
  main();
} catch (error) {
  fail(error);
}
