// Tiến trình Realtime: Socket.IO cho Phiên ghép đội ẩn danh, kênh kết nối và thông báo.
// Khung rỗng (T-008). Redis adapter và xác thực cookie phiên khi bắt tay thêm ở T-030.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import { ConfigError, describeListenError, readOrigin, readPort } from "@ud-nexus/core";
import { Server } from "socket.io";

const DEFAULT_PORT = 4001;
const DEV_WEB_ORIGIN = "http://localhost:3000";
// Mặc định chỉ nghe trên máy cục bộ; Docker Compose (T-009) đặt BIND_HOST=0.0.0.0.
const DEFAULT_BIND_HOST = "127.0.0.1";
// Quá thời hạn này mà chưa đóng xong thì thoát cưỡng bức (Docker gửi SIGKILL sau 10 giây).
const SHUTDOWN_TIMEOUT_MS = 8_000;

function handleHttp(req: IncomingMessage, res: ServerResponse): void {
  // Socket.IO tự xử lý /socket.io/; ở đây chỉ còn health check (API-130).
  if (req.method === "GET" && req.url === "/health/live") {
    res.writeHead(200, { "Content-Type": "application/json" }).end('{"status":"ok"}');
    return;
  }
  res.writeHead(404, { "Content-Type": "application/json" }).end('{"statusCode":404}');
}

function main(): void {
  const port = readPort(process.env, "REALTIME_PORT", DEFAULT_PORT);
  const host = process.env.BIND_HOST?.trim() || DEFAULT_BIND_HOST;
  // Production bắt buộc đặt WEB_ORIGIN. CORS chỉ chặn ở trình duyệt nên T-030 kiểm tra thêm
  // header Origin trong allowRequest khi xác thực cookie phiên.
  const webOrigin = readOrigin(process.env, "WEB_ORIGIN", DEV_WEB_ORIGIN);

  const httpServer = createServer(handleHttp);
  const io = new Server(httpServer, {
    cors: { origin: webOrigin, credentials: true },
  });

  // Lỗi mở cổng xảy ra bất đồng bộ nên không đi qua try/catch quanh main().
  httpServer.once("error", (error: NodeJS.ErrnoException) => {
    fail(describeListenError(error, "REALTIME_PORT", port) ?? error);
  });
  httpServer.listen(port, host, () => {
    console.info(`[realtime] Socket.IO đang chạy tại http://${host}:${port}`);
  });

  let isShuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.info(`[realtime] Nhận ${signal}, đóng kết nối...`);
    setTimeout(() => {
      console.error("[realtime] Đóng quá thời hạn, thoát cưỡng bức");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();
    // io.close() ngắt mọi socket rồi đóng luôn httpServer.
    void io.close((error) => {
      if (error) console.error("[realtime] Lỗi khi đóng máy chủ", error);
      process.exit(error ? 1 : 0);
    });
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
