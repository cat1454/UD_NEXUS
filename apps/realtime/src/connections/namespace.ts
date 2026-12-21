// Namespace /connections: vào kênh, gửi tin, nhận trạng thái của kênh trao đổi (WS-13 → WS-16, N04, N06,
// N07). Dùng chung cho SAVED và FEED; chính sách từng loại nằm trong adapter (adapter.ts).
import {
  ApiError,
  CONNECTION_EVENTS,
  SYSTEM_ROLES,
  connectionChannelRoom,
  connectionUserRoom,
  joinChannelSchema,
  resolveCorrelationId,
  sendChannelMessageSchema,
  toSocketError,
  validationError,
  type ConnectionChannelType,
  type ConnectionsBridgeMessage,
  type LogContext,
} from "@ud-nexus/core";
import type { DefaultEventsMap, Namespace, Socket } from "socket.io";

import { authorizeSocket, type FindPrincipal } from "../access";
import type { SocketEventObservation } from "../event-observation";
import type { SocketIdentity } from "../session-auth";

import type { ConnectionChannelAdapter, ConnectionChannelAdapters } from "./adapter";

type ConnectionsSocketData = SocketIdentity & { correlationId?: string };

export type ConnectionsNamespace = Namespace<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  ConnectionsSocketData
>;
type ConnectionsSocket = Socket<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  ConnectionsSocketData
>;

export interface ConnectionsNamespaceDeps {
  readonly observeEvent?: (input: SocketEventObservation) => void;
  readonly adapters: ConnectionChannelAdapters;
  readonly findPrincipal: FindPrincipal;
  readonly now: () => Date;
  readonly logger: {
    readonly error: (message: string, error?: unknown, context?: LogContext) => void;
  };
}

/** Mọi người đã đăng nhập; quyền vào từng kênh do adapter kiểm theo tư cách hai bên. */
const SIGNED_IN = { scope: "system", systemRoles: SYSTEM_ROLES } as const;

export function createConnectionsHandlers(
  nsp: ConnectionsNamespace,
  deps: ConnectionsNamespaceDeps,
) {
  const pending = new Set<Promise<unknown>>();
  let isClosing = false;

  function track(task: Promise<unknown>): void {
    pending.add(task);
    void task.finally(() => pending.delete(task));
  }

  /** Loại chưa đăng ký adapter thì từ chối như kênh không tồn tại. */
  function adapterOf(type: ConnectionChannelType): ConnectionChannelAdapter {
    const adapter = deps.adapters.get(type);
    if (adapter === undefined) throw new ApiError("NOT_FOUND");
    return adapter;
  }

  async function joinChannel(socket: ConnectionsSocket, body: unknown) {
    const { channelType, channelId } = parseBody(joinChannelSchema, body);
    const adapter = adapterOf(channelType);
    const decision = await adapter.authorizeJoin(channelId, socket.data.userId, deps.now());
    if (decision === null) throw new ApiError("NOT_FOUND");
    // Vào phòng trước rồi đọc lại trạng thái: thay đổi trong lúc join không bị mất giữa ack và WS-16.
    const room = connectionChannelRoom(channelType, channelId);
    await socket.join(room);
    const latest = await adapter.authorizeJoin(channelId, socket.data.userId, deps.now());
    if (latest === null) {
      await socket.leave(room);
      throw new ApiError("NOT_FOUND");
    }
    return { isReadOnly: latest.isReadOnly, ...latest.status };
  }

  async function sendChannelMessage(socket: ConnectionsSocket, body: unknown) {
    const input = parseBody(sendChannelMessageSchema, body);
    const result = await adapterOf(input.channelType).sendMessage({
      channelId: input.channelId,
      userId: socket.data.userId,
      clientMsgId: input.clientMsgId,
      text: input.text,
      now: deps.now(),
    });
    if (result.payload !== null) {
      nsp
        .to(connectionChannelRoom(input.channelType, input.channelId))
        .emit(CONNECTION_EVENTS.channelMessageCreated, result.payload);
      const unread = { channelType: input.channelType, channelId: result.payload.channelId };
      for (const userId of result.recipientIds) {
        nsp.to(connectionUserRoom(userId)).emit(CONNECTION_EVENTS.channelUnreadChanged, unread);
      }
    }
    return { messageId: result.messageId };
  }

  /** Kiểm lại phiên ở mỗi sự kiện (guard T-029), trả kết quả hoặc lỗi qua ack. */
  function listen(
    socket: ConnectionsSocket,
    event: string,
    run: (body: unknown) => Promise<object>,
  ) {
    socket.on(event, (...args: unknown[]) => {
      const last = args.at(-1);
      const ack = typeof last === "function" ? (last as (reply: object) => void) : undefined;
      const body = ack !== undefined && args.length === 1 ? undefined : args[0];
      const correlationId = socket.data.correlationId ?? resolveCorrelationId(null);
      const observation = {
        event: "message" as const,
        operationId: event,
        correlationId,
        userId: socket.data.userId,
        startedAt: performance.now(),
      };
      const handled = (async () => {
        const decision = await authorizeSocket(
          socket.data,
          SIGNED_IN,
          deps.findPrincipal,
          deps.now(),
        );
        if (decision !== "ALLOW") {
          ack?.(toSocketError(new ApiError("UNAUTHENTICATED"), correlationId));
          deps.observeEvent?.({ ...observation, status: 401, errorCode: "UNAUTHENTICATED" });
          socket.disconnect(true);
          return;
        }
        if (ack === undefined) return;
        ack(await run(body));
        deps.observeEvent?.({ ...observation, status: 200 });
      })().catch((error: unknown) => {
        if (!(error instanceof ApiError)) {
          deps.logger.error(`[realtime] Lỗi khi xử lý ${event}`, error, { correlationId });
        }
        const reply = toSocketError(error, correlationId);
        ack?.(reply);
        deps.observeEvent?.({
          ...observation,
          status: error instanceof ApiError ? error.statusCode : 500,
          errorCode: reply.errorCode,
        });
      });
      track(handled);
    });
  }

  function onConnection(socket: ConnectionsSocket): void {
    // Phòng riêng nhận WS-22 (số chưa đọc đổi) cho mọi kênh của mình, kể cả kênh chưa mở trên tab này.
    void socket.join(connectionUserRoom(socket.data.userId));
    listen(socket, CONNECTION_EVENTS.joinChannel, (body) => joinChannel(socket, body));
    listen(socket, CONNECTION_EVENTS.sendChannelMessage, (body) =>
      sendChannelMessage(socket, body),
    );
  }

  /**
   * Tin Web phát qua Redis sau khi commit (API gửi tin, mở, đóng kênh) hoặc Worker phát (hết hạn, nhắc).
   * Mọi tiến trình nhận và chỉ phát cho socket cục bộ nên không ai nhận hai lần.
   */
  function onBridgeMessage(message: ConnectionsBridgeMessage): void {
    if (isClosing) return;
    const { channelType, channelId } = message.payload;
    const unread = { channelType, channelId };
    if (message.type === "channel_read") {
      // Tab khác của chính người vừa đọc cập nhật số; không phát vào phòng kênh nên bên kia không biết.
      nsp.local
        .to(connectionUserRoom(message.payload.userId))
        .emit(CONNECTION_EVENTS.channelUnreadChanged, unread);
      return;
    }
    const room = nsp.local.to(connectionChannelRoom(channelType, channelId));
    if (message.type === "channel_message_created") {
      room.emit(CONNECTION_EVENTS.channelMessageCreated, message.payload);
      for (const userId of message.recipientIds ?? []) {
        nsp.local
          .to(connectionUserRoom(userId))
          .emit(CONNECTION_EVENTS.channelUnreadChanged, unread);
      }
    } else {
      room.emit(CONNECTION_EVENTS.channelStatusChanged, message.payload);
    }
  }

  async function close(): Promise<void> {
    isClosing = true;
    while (pending.size > 0) await Promise.allSettled([...pending]);
  }

  return { onConnection, onBridgeMessage, close };
}

function parseBody<T>(
  schema: {
    safeParse: (
      value: unknown,
    ) =>
      { success: true; data: T } | { success: false; error: Parameters<typeof validationError>[1] };
  },
  body: unknown,
): T {
  const result = schema.safeParse(body);
  if (!result.success) throw validationError("body", result.error);
  return result.data;
}
