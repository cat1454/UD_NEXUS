// Tiến trình Worker: hàng đợi BullMQ cho hẹn giờ công bố, hết hạn tự động và Outbox.
// Khung rỗng (T-008). Hàng đợi và quét bù khi khởi động thêm ở T-031, Outbox ở T-032.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import { ConfigError, describeListenError, readPort } from "@ud-nexus/core";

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
    // T-031: đóng hàng đợi BullMQ trước, rồi mới đóng health server.
    healthServer.close((error) => {
      if (error) console.error("[worker] Lỗi khi đóng health server", error);
      process.exit(error ? 1 : 0);
    });
    healthServer.closeAllConnections();
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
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
