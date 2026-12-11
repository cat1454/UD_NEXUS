// Máy chủ Socket.IO của Realtime (T-030): Redis adapter để nhiều tiến trình chia sẻ phòng, xác thực
// cookie phiên khi bắt tay. Tách khỏi index.ts để test tích hợp dựng được hai tiến trình trong một test.
import {
  createServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from "node:http";

import { createAdapter } from "@socket.io/redis-adapter";
import { respondHealth, type ReadinessReport } from "@ud-nexus/core";
import type { Redis } from "ioredis";
import { Server, type DefaultEventsMap } from "socket.io";

import {
  HANDSHAKE_ERROR,
  authenticateHandshake,
  identityOf,
  isOriginAllowed,
  type FindSessionByTokenHash,
  type FindSessionsByIds,
  type SocketIdentity,
} from "./session-auth";

/** Kiểu sự kiện để mặc định; task nghiệp vụ (T-044, T-070...) khai báo sự kiện của mình khi thêm. */
export type RealtimeIo = Server<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  SocketIdentity
>;

export interface RealtimeLogger {
  readonly error: (message: string, error?: unknown) => void;
}

export interface RealtimeServerOptions {
  /** Origin của Web (WEB_ORIGIN); CORS và kiểm tra header Origin khi bắt tay. */
  readonly webOrigin: string;
  readonly findSession: FindSessionByTokenHash;
  readonly findSessionsByIds: FindSessionsByIds;
  /** Hai kết nối Redis riêng: một để publish, một ở chế độ subscribe. */
  readonly pubClient: Redis;
  readonly subClient: Redis;
  readonly logger: RealtimeLogger;
  readonly now?: () => Date;
  /** Chu kỳ kiểm lại phiên của socket đang mở; mặc định {@link SESSION_RECHECK_INTERVAL_MS}. */
  readonly sessionRecheckIntervalMs?: number;
  /** Kiểm CSDL, Redis cho `GET /health/ready` (API-131, T-047); bỏ trống thì luôn sẵn sàng. */
  readonly readiness?: () => Promise<ReadinessReport>;
}

export interface RealtimeServer {
  readonly httpServer: HttpServer;
  readonly io: RealtimeIo;
  /** Kiểm lại phiên của mọi socket trên tiến trình này ngay; trả số socket đã bị ngắt. */
  readonly recheckSessions: () => Promise<number>;
}

/**
 * Phiên chỉ được kiểm khi bắt tay, nên socket đang mở phải được kiểm lại định kỳ để ngắt khi phiên bị
 * thu hồi (đăng xuất, khóa tài khoản) hoặc hết hạn. 60 giây khớp độ trễ gia hạn phiên của Web (ADR-24).
 */
export const SESSION_RECHECK_INTERVAL_MS = 60_000;

/** Phòng riêng của một người dùng: mọi tab, mọi tiến trình realtime của người đó (thông báo, T-044). */
export function userRoom(userId: string): string {
  return `user:${userId}`;
}

const ALWAYS_READY: ReadinessReport = { isReady: true, isShuttingDown: false, checks: {} };

/** Socket.IO tự xử lý /socket.io/; ở đây chỉ còn health check (API-130, API-131). */
function createHttpHandler(
  readiness: () => Promise<ReadinessReport>,
  logger: RealtimeLogger,
): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    respondHealth(req.method, req.url, readiness).then(
      (health) => {
        const status = health?.status ?? 404;
        const body = health?.body ?? { statusCode: 404 };
        res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
      },
      (error: unknown) => {
        logger.error("[realtime] Lỗi khi trả health check", error);
        res.writeHead(500, { "Content-Type": "application/json" }).end('{"statusCode":500}');
      },
    );
  };
}

export function createRealtimeServer(options: RealtimeServerOptions): RealtimeServer {
  const now = options.now ?? (() => new Date());
  const readiness = options.readiness ?? (() => Promise.resolve(ALWAYS_READY));
  const httpServer = createServer(createHttpHandler(readiness, options.logger));
  const io: RealtimeIo = new Server(httpServer, {
    cors: { origin: options.webOrigin, credentials: true },
    allowRequest: (req, callback) => {
      callback(null, isOriginAllowed(req.headers.origin, options.webOrigin));
    },
    adapter: createAdapter(options.pubClient, options.subClient),
  });

  io.use((socket, next) => {
    authenticateHandshake(socket.request.headers.cookie, now(), options.findSession).then(
      (identity) => {
        if (identity === null) {
          next(new Error(HANDSHAKE_ERROR.unauthenticated));
          return;
        }
        socket.data = identity;
        next();
      },
      (error: unknown) => {
        options.logger.error("[realtime] Không tra được phiên khi bắt tay", error);
        next(new Error(HANDSHAKE_ERROR.unavailable));
      },
    );
  });

  io.on("connection", (socket) => {
    void socket.join(userRoom(socket.data.userId));
  });

  const recheckSessions = () => disconnectEndedSessions(io, options.findSessionsByIds, now());
  // CSDL chậm hơn một chu kỳ thì bỏ lượt kế tiếp thay vì chồng thêm truy vấn.
  let isRechecking = false;
  const timer = setInterval(() => {
    if (isRechecking) return;
    isRechecking = true;
    recheckSessions()
      .catch((error: unknown) => {
        options.logger.error("[realtime] Không kiểm lại được phiên của socket đang mở", error);
      })
      .finally(() => {
        isRechecking = false;
      });
  }, options.sessionRecheckIntervalMs ?? SESSION_RECHECK_INTERVAL_MS);
  timer.unref();
  httpServer.once("close", () => clearInterval(timer));

  return { httpServer, io, recheckSessions };
}

/** Ngắt socket cục bộ có phiên không còn dùng được; socket nối tới tiến trình khác do tiến trình đó kiểm. */
async function disconnectEndedSessions(
  io: RealtimeIo,
  findSessionsByIds: FindSessionsByIds,
  now: Date,
): Promise<number> {
  const sockets = await io.local.fetchSockets();
  if (sockets.length === 0) return 0;

  const sessionIds = [...new Set(sockets.map((socket) => socket.data.sessionId))];
  const records = await findSessionsByIds(sessionIds);
  const usable = new Set(
    records.filter((record) => identityOf(record, now) !== null).map((record) => record.id),
  );

  const ended = sockets.filter((socket) => !usable.has(socket.data.sessionId));
  for (const socket of ended) socket.disconnect(true);
  return ended.length;
}
