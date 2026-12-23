// Máy chủ Socket.IO của Realtime (T-030): Redis adapter để nhiều tiến trình chia sẻ phòng, xác thực
// cookie phiên khi bắt tay ở mọi namespace (/ và /drop, T-070). Tách khỏi index.ts để test tích hợp dựng được hai tiến trình trong một test.
import {
  createServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from "node:http";

import { createAdapter } from "@socket.io/redis-adapter";
import {
  ApiError,
  CONNECTIONS_BRIDGE_CHANNEL,
  CONNECTIONS_NAMESPACE,
  CORRELATION_ID_HEADER,
  DROP_NAMESPACE,
  EDITOR_BRIDGE_CHANNEL,
  EDITOR_LOCK_RECONCILE_INTERVAL_MS,
  EDITOR_NAMESPACE,
  DROP_ROOM_OUTCOME_CHANNEL,
  DROP_ROOM_SWEEP_INTERVAL_MS,
  DROP_TIME_SYNC_INTERVAL_MS,
  USER_SUSPENDED_CHANNEL,
  checkReadiness,
  createRedisSubmissionFieldLockStore,
  parseEditorBridgeMessage,
  observationJson,
  observationLevel,
  parseDropRoomOutcomeMessage,
  parseConnectionsBridgeMessage,
  parseUserSuspendedMessage,
  pseudonymizeUserId,
  type ErrorCode,
  type LogContext,
  resolveCorrelationId,
  respondHealth,
  toSocketError,
  withSingleFlight,
  type ReadinessReport,
  type RenewableFieldLockStore,
} from "@ud-nexus/core";
import type { Redis } from "ioredis";
import { Server, type DefaultEventsMap, type Socket } from "socket.io";

import type { FindPrincipal } from "./access";
import { createConnectionLimiter } from "./connection-limit";
import type { ConnectionChannelAdapters } from "./connections/adapter";
import { createConnectionsHandlers } from "./connections/namespace";
import { createDropHandlers, type DropNamespace, type DropSocketData } from "./drop/namespace";
import { createEditorHandlers } from "./editor/namespace";
import type { EditorStore } from "./editor/store";
import { createDropPresence } from "./drop/presence";
import { createEventLimiter } from "./event-limit";
import { createLineWriter } from "./log-writer";
import type { DropStore } from "./drop/store";
import {
  HANDSHAKE_ERROR,
  authenticateHandshake,
  identityOf,
  isOriginAllowed,
  type FindSessionByTokenHash,
  type FindSessionsByIds,
} from "./session-auth";

/** Kiểu sự kiện để mặc định; task nghiệp vụ (T-044...) khai báo sự kiện của mình khi thêm. */
export type RealtimeIo = Server<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  DropSocketData
>;

type RealtimeSocket = Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, DropSocketData>;

export interface RealtimeLogger {
  readonly info?: (line: string) => void;
  /** ID nghiệp vụ truyền qua `context.refs`; logger JSON chỉ ghi dạng HMAC theo `LOG_HMAC_KEY` (T-082). */
  readonly error: (message: string, error?: unknown, context?: LogContext) => void;
}

export interface RealtimeServerOptions {
  /** Origin của Web (WEB_ORIGIN); CORS và kiểm tra header Origin khi bắt tay. */
  readonly webOrigin: string;
  readonly findSession: FindSessionByTokenHash;
  readonly findSessionsByIds: FindSessionsByIds;
  /** Guard phân quyền chạy ở mỗi sự kiện của phòng (T-029). */
  readonly findPrincipal: FindPrincipal;
  /** Dữ liệu phòng thảo luận (T-070). */
  readonly dropStore: DropStore;
  /** Quyền thành viên đội của namespace /editor (T-056). */
  readonly editorStore: EditorStore;
  /** Kho khóa trường; mặc định dùng Redis qua `pubClient`. Test chèn bản lỗi để thử Redis hỏng. */
  readonly lockStore?: RenewableFieldLockStore;
  /** Chu kỳ đối chiếu khóa trường với Redis; mặc định {@link EDITOR_LOCK_RECONCILE_INTERVAL_MS}. */
  readonly editorReconcileIntervalMs?: number;
  /** Chu kỳ phát server_time; mặc định {@link DROP_TIME_SYNC_INTERVAL_MS}. */
  readonly timeSyncIntervalMs?: number;
  /**
   * Adapter theo loại kênh của namespace /connections (SAVED, FEED). Loại chưa đăng ký bị từ chối;
   * bỏ trống thì namespace từ chối mọi kênh.
   */
  readonly connectionAdapters?: ConnectionChannelAdapters;
  /** Hai kết nối Redis riêng: một để publish, một ở chế độ subscribe. */
  readonly pubClient: Redis;
  readonly subClient: Redis;
  readonly logger: RealtimeLogger;
  /** Khóa HMAC ẩn danh hóa định danh người dùng trong log (LOG_HMAC_KEY); thiếu thì log bỏ trường actor. */
  readonly logHmacKey?: string;
  /** Nơi ghi dòng log quan sát (mỗi dòng một JSON); mặc định console theo mức. */
  readonly writeLog?: (level: "info" | "warn" | "error", line: string) => void;
  readonly now?: () => Date;
  /** Chu kỳ kiểm lại phiên của socket đang mở; mặc định {@link SESSION_RECHECK_INTERVAL_MS}. */
  readonly sessionRecheckIntervalMs?: number;
  /** Chu kỳ quét hạn giữ chỗ và phòng im lặng; mặc định {@link DROP_ROOM_SWEEP_INTERVAL_MS}. */
  readonly dropSweepIntervalMs?: number;
  /**
   * Kiểm CSDL, Redis cho `GET /health/ready` (API-131, T-047); bỏ trống thì coi các phụ thuộc này ổn.
   * Máy chủ tự thêm phép kiểm `userSuspended`: đã đăng ký được kênh khóa tài khoản.
   */
  readonly readiness?: () => Promise<ReadinessReport>;
}

export interface RealtimeServer {
  readonly httpServer: HttpServer;
  readonly io: RealtimeIo;
  /** Kiểm lại phiên của mọi socket trên tiến trình này ngay; trả số socket đã bị ngắt. */
  readonly recheckSessions: () => Promise<number>;
  /**
   * Lượt đăng ký kênh `user:suspended` lúc khởi động đã xong, được hoặc không (lỗi đã ghi log). Không
   * được thì `/health/ready` trả 503 và đăng ký lại ở mỗi lượt kiểm.
   */
  readonly ready: Promise<void>;
  /**
   * Chờ việc đang chạy của phòng thảo luận rồi ngắt mọi socket và đóng máy chủ HTTP. Gọi trước khi
   * đóng Redis và CSDL: Redis adapter publish không chờ, đóng sớm thành unhandledRejection.
   */
  readonly close: () => Promise<void>;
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

/**
 * Instance chưa nghe kênh khóa tài khoản thì chưa được nhận kết nối (WS-01). SUBSCRIBE lặp lại không có
 * tác dụng phụ, nên mỗi lượt kiểm đăng ký lại: lỗi tạm thời tự khỏi mà không cần khởi động lại.
 */
async function withSuspensionCheck(
  report: Promise<ReadinessReport>,
  listen: () => Promise<unknown>,
): Promise<ReadinessReport> {
  const [base, listening] = await Promise.all([report, checkReadiness({ userSuspended: listen })]);
  return {
    ...base,
    isReady: base.isReady && listening.isReady,
    checks: { ...base.checks, ...listening.checks },
  };
}

const infoLines = createLineWriter(process.stdout);
process.once("exit", infoLines.flush);

/** Ghi dòng log JSON theo mức: dòng info gộp theo vòng event loop, cảnh báo và lỗi ghi ngay ra stderr. */
function writeToConsole(level: "info" | "warn" | "error", line: string): void {
  if (level === "info") infoLines.write(line);
  else if (level === "warn") console.warn(line);
  else console.error(line);
}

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
  const dependencies = options.readiness ?? (() => Promise.resolve(ALWAYS_READY));
  const listenForSuspensions = withSingleFlight(() =>
    options.subClient.subscribe(
      USER_SUSPENDED_CHANNEL,
      EDITOR_BRIDGE_CHANNEL,
      CONNECTIONS_BRIDGE_CHANNEL,
    ),
  );
  const listenForOutcomes = withSingleFlight(() =>
    options.subClient.subscribe(DROP_ROOM_OUTCOME_CHANNEL),
  );
  // Hai kênh Pub/Sub của Web/Worker: khóa tài khoản (WS-01) và kết quả phòng (WS-11).
  const listenChannels = () => Promise.all([listenForSuspensions(), listenForOutcomes()]);
  const readiness = () => withSuspensionCheck(dependencies(), listenChannels);
  const httpServer = createServer(createHttpHandler(readiness, options.logger));
  const io: RealtimeIo = new Server(httpServer, {
    // Long-polling cần mọi request của một phiên tới đúng một tiến trình; Web chỉ dùng WebSocket nên chạy
    // được nhiều tiến trình mà proxy không phải ghim phiên.
    transports: ["websocket"],
    cors: { origin: options.webOrigin, credentials: true },
    allowRequest: (req, callback) => {
      callback(null, isOriginAllowed(req.headers.origin, options.webOrigin));
    },
    adapter: createAdapter(options.pubClient, options.subClient),
  });

  const writeLog = options.writeLog ?? writeToConsole;
  const observe = (input: {
    event: "handshake" | "disconnect" | "message";
    correlationId: string;
    status: number;
    userId?: string;
    startedAt: number;
    operationId?: string;
    errorCode?: ErrorCode;
  }): void => {
    const key = options.logHmacKey;
    const errorCode =
      input.errorCode ?? (input.status >= 500 ? ("INTERNAL_ERROR" as const) : undefined);
    const line = observationJson(
      {
        service: "realtime",
        event: input.event,
        correlationId: input.correlationId,
        status: input.status,
        userId: input.userId,
        durationMs: performance.now() - input.startedAt,
        operationId: input.operationId,
        errorCode,
      },
      now(),
      (id) => (key === undefined ? undefined : pseudonymizeUserId(id, key)),
    );
    writeLog(observationLevel(input.status, errorCode), line);
  };

  /** Chặn sự kiện gửi dồn trước mọi handler; vượt ngưỡng thì trả lỗi qua ack, không tra CSDL. */
  const limitEvents = (socket: RealtimeSocket, correlationId: string, userId: string): void => {
    const hit = createEventLimiter();
    socket.use((packet, next) => {
      const startedAt = performance.now();
      const result = hit();
      const observeRejected = (status: number, errorCode?: ErrorCode) =>
        observe({
          event: "message",
          operationId: "unknown",
          correlationId,
          status,
          userId,
          startedAt,
          errorCode,
        });
      if (result.allowed) {
        // Namespace gốc chỉ phát thông báo, chưa có handler cho sự kiện từ client. Namespace khác tự ghi
        // log từng sự kiện với thời gian xử lý và mã trạng thái thực.
        if (socket.nsp.name === "/") observeRejected(400);
        next();
        return;
      }
      if (result.isFirstRejection) observeRejected(429, "RATE_LIMITED");
      const ack: unknown = packet.at(-1);
      if (typeof ack !== "function") return;
      const { retryAfterSeconds } = result;
      const error = new ApiError("RATE_LIMITED", { details: { retryAfterSeconds } });
      (ack as (reply: object) => void)(toSocketError(error, correlationId));
    });
  };

  const connectionLimiter = createConnectionLimiter();
  /** Giữ chỗ cho kết nối; `false` khi tài khoản đã mở đủ số kết nối của namespace. */
  const reserveConnection = (socket: RealtimeSocket, userId: string): boolean => {
    // Kết nối đóng trong lúc tra phiên thì Socket.IO tự dọn và không phát sự kiện nào để nhả chỗ.
    if (socket.conn.readyState !== "open") return true;
    const free = connectionLimiter.reserve(socket.nsp.name, userId);
    if (free === null) return false;
    const release = () => {
      free();
      socket.conn.off("close", release);
    };
    // `disconnect` không phát khi kết nối đóng trước lúc vào namespace, nên nghe thêm `close`.
    socket.once("disconnect", release);
    socket.conn.once("close", release);
    return true;
  };

  const authenticate = (socket: RealtimeSocket, next: (error?: Error) => void): void => {
    const started = performance.now();
    const authId: unknown = socket.handshake.auth?.correlationId;
    const header = socket.request.headers[CORRELATION_ID_HEADER];
    const correlationId = resolveCorrelationId(
      typeof authId === "string" ? authId : typeof header === "string" ? header : undefined,
    );
    const emit = (event: "handshake" | "disconnect", status: number, userId?: string) =>
      observe({ event, correlationId, status, userId, startedAt: started });
    authenticateHandshake(socket.request.headers.cookie, now(), options.findSession).then(
      (identity) => {
        if (identity === null) {
          emit("handshake", 401);
          next(new Error(HANDSHAKE_ERROR.unauthenticated));
          return;
        }
        if (!reserveConnection(socket, identity.userId)) {
          emit("handshake", 429, identity.userId);
          next(new Error(HANDSHAKE_ERROR.tooManyConnections));
          return;
        }
        socket.data = { ...identity, correlationId };
        emit("handshake", 200, identity.userId);
        limitEvents(socket, correlationId, identity.userId);
        socket.once("disconnect", () => emit("disconnect", 200, identity.userId));
        next();
      },
      (error: unknown) => {
        options.logger.error("[realtime] Không tra được phiên khi bắt tay", error, {
          correlationId,
        });
        emit("handshake", 500);
        next(new Error(HANDSHAKE_ERROR.unavailable));
      },
    );
  };

  // Middleware của namespace "/" không áp cho namespace khác: mỗi namespace gắn riêng.
  io.use(authenticate);
  const drop: DropNamespace = io.of(DROP_NAMESPACE);
  drop.use(authenticate);

  io.on("connection", (socket) => {
    void socket.join(userRoom(socket.data.userId));
  });

  const dropHandlers = createDropHandlers(drop, {
    store: options.dropStore,
    redis: options.pubClient,
    presence: createDropPresence(options.pubClient),
    findPrincipal: options.findPrincipal,
    now,
    logger: options.logger,
    observeEvent: observe,
  });
  drop.on("connection", dropHandlers.onConnection);

  const editor: DropNamespace = io.of(EDITOR_NAMESPACE);
  editor.use(authenticate);
  const editorHandlers = createEditorHandlers(editor, {
    store: options.editorStore,
    lockStore: options.lockStore ?? createRedisSubmissionFieldLockStore(options.pubClient),
    findPrincipal: options.findPrincipal,
    now,
    logger: options.logger,
  });
  const connections: DropNamespace = io.of(CONNECTIONS_NAMESPACE);
  connections.use(authenticate);
  const connectionHandlers = createConnectionsHandlers(connections, {
    observeEvent: observe,
    adapters: options.connectionAdapters ?? new Map(),
    findPrincipal: options.findPrincipal,
    now,
    logger: options.logger,
  });
  editor.on("connection", editorHandlers.onConnection);
  connections.on("connection", connectionHandlers.onConnection);

  const namespaces = [io.of("/"), drop, editor, connections] as const;
  const recheckSessions = () =>
    disconnectEndedSessions(namespaces, options.findSessionsByIds, now());

  // WS-01, QT1: khóa tài khoản phải ngắt ngay, không chờ lượt kiểm lại định kỳ. Mỗi tiến trình nghe kênh
  // và tự ngắt socket cục bộ, nên socket ở instance nào cũng bị ngắt. Redis adapter bỏ qua kênh lạ trên
  // cùng kết nối subscribe.
  const onSuspended = (channel: string, raw: string): void => {
    if (channel === EDITOR_BRIDGE_CHANNEL) {
      const message = parseEditorBridgeMessage(raw);
      if (message === null) {
        options.logger.error("[realtime] Bỏ qua tin submission:editor-events sai định dạng");
        return;
      }
      editorHandlers.onBridgeMessage(message);
      return;
    }
    if (channel === CONNECTIONS_BRIDGE_CHANNEL) {
      const message = parseConnectionsBridgeMessage(raw);
      if (message === null) {
        options.logger.error("[realtime] Bỏ qua tin connections:events sai định dạng");
        return;
      }
      connectionHandlers.onBridgeMessage(message);
      return;
    }
    if (channel !== USER_SUSPENDED_CHANNEL) return;
    const userId = parseUserSuspendedMessage(raw);
    if (userId === null) {
      options.logger.error("[realtime] Bỏ qua tin user:suspended sai định dạng");
      return;
    }
    disconnectUserSockets(namespaces, userId).catch((error: unknown) => {
      options.logger.error("[realtime] Không ngắt được socket của tài khoản vừa bị khóa", error);
    });
  };
  options.subClient.on("message", onSuspended);
  // T-098: Web hoặc Worker chốt kết quả phòng thì mỗi tiến trình tự phát WS-11 cho socket của mình.
  const onOutcome = (channel: string, raw: string): void => {
    if (channel !== DROP_ROOM_OUTCOME_CHANNEL) return;
    const roomId = parseDropRoomOutcomeMessage(raw);
    if (roomId === null) {
      options.logger.error("[realtime] Bỏ qua tin drop:room-outcome sai định dạng");
      return;
    }
    dropHandlers.deliverOutcome(roomId);
  };
  options.subClient.on("message", onOutcome);
  const ready = listenChannels().then(
    () => undefined,
    (error: unknown) => {
      options.logger.error("[realtime] Không subscribe được kênh user:suspended", error);
    },
  );
  const stopRecheck = repeat(
    recheckSessions,
    options.sessionRecheckIntervalMs ?? SESSION_RECHECK_INTERVAL_MS,
    (error) => {
      options.logger.error("[realtime] Không kiểm lại được phiên của socket đang mở", error);
    },
  );
  const stopTimeSync = repeat(
    dropHandlers.tick,
    options.timeSyncIntervalMs ?? DROP_TIME_SYNC_INTERVAL_MS,
    (error) => {
      options.logger.error("[realtime] Không đồng bộ được giờ cho phòng thảo luận", error);
    },
  );
  const stopSweep = repeat(
    dropHandlers.sweep,
    options.dropSweepIntervalMs ?? DROP_ROOM_SWEEP_INTERVAL_MS,
    (error) => {
      options.logger.error("[realtime] Không quét được phòng thảo luận", error);
    },
  );
  const stopEditorReconcile = repeat(
    editorHandlers.tick,
    options.editorReconcileIntervalMs ?? EDITOR_LOCK_RECONCILE_INTERVAL_MS,
    (error) => {
      options.logger.error("[realtime] Không đối chiếu được khóa trường của hồ sơ", error);
    },
  );
  httpServer.once("close", () => {
    stopEditorReconcile();
    stopRecheck();
    stopSweep();
    stopTimeSync();
  });

  const close = async () => {
    options.subClient.off("message", onSuspended);
    options.subClient.off("message", onOutcome);
    await dropHandlers.close();
    await editorHandlers.close();
    await connectionHandlers.close();
    await io.close();
  };

  return { httpServer, io, recheckSessions, ready, close };
}

/** Ngắt mọi socket cục bộ của một người ở mọi namespace; tiến trình khác tự ngắt socket của nó. */
async function disconnectUserSockets(
  namespaces: readonly DropNamespace[],
  userId: string,
): Promise<number> {
  const sockets = (
    await Promise.all(namespaces.map((namespace) => namespace.local.fetchSockets()))
  ).flat();
  const owned = sockets.filter((socket) => socket.data.userId === userId);
  for (const socket of owned) socket.disconnect(true);
  return owned.length;
}

/**
 * Chạy `task` theo chu kỳ, trả hàm dừng. Lượt trước chưa xong (CSDL chậm hơn một chu kỳ) thì bỏ lượt
 * kế tiếp thay vì chồng thêm truy vấn.
 */
function repeat(
  task: () => Promise<unknown>,
  intervalMs: number,
  onError: (error: unknown) => void,
): () => void {
  let isRunning = false;
  const timer = setInterval(() => {
    if (isRunning) return;
    isRunning = true;
    task()
      .catch(onError)
      .finally(() => {
        isRunning = false;
      });
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

/** Ngắt socket cục bộ có phiên không còn dùng được; socket nối tới tiến trình khác do tiến trình đó kiểm. */
async function disconnectEndedSessions(
  namespaces: readonly DropNamespace[],
  findSessionsByIds: FindSessionsByIds,
  now: Date,
): Promise<number> {
  const sockets = (
    await Promise.all(namespaces.map((namespace) => namespace.local.fetchSockets()))
  ).flat();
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
