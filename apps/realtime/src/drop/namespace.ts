// Namespace /drop: vào phòng, đồng hồ máy chủ, tin nhắn, ghim ý của phòng thảo luận ẩn danh
// (N03, N04, WS-01 → WS-05, WS-07, WS-09, T-070, T-071). Giữ chỗ, kết thúc sớm và gợi mở ở lifecycle.ts.
// Mỗi socket ở tối đa một phòng.
import {
  ApiError,
  DROP_EVENTS,
  SYSTEM_ROLES,
  buildDropRoomOutcome,
  dropSubmitChoiceSchema,
  buildDropRoomDetail,
  buildDropRoomState,
  dropPinMessageSchema,
  dropRoomClock,
  dropRoomRefSchema,
  dropSendMessageSchema,
  resolveCorrelationId,
  toSocketError,
  validationError,
} from "@ud-nexus/core";
import type { DefaultEventsMap, Namespace, Socket } from "socket.io";

import { authorizeSocket, type FindPrincipal } from "../access";
import type { SocketEventObservation } from "../event-observation";
import type { SocketIdentity } from "../session-auth";

import { createKeyedQueue } from "./keyed-queue";
import { createDropLifecycle } from "./lifecycle";
import type { DropPresence } from "./presence";
import { sendDropMessage, type SendMessageDeps } from "./send-message";

export interface DropSocketData extends SocketIdentity {
  /** Phòng socket đang ở, sau join_room. */
  dropRoom?: { readonly roomId: string; readonly participantId: string };
  /** Mã tương quan của kết nối (T-082): nhận lúc bắt tay hoặc được cấp mới. */
  correlationId?: string;
}

export type DropNamespace = Namespace<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  DropSocketData
>;
type DropSocket = Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, DropSocketData>;

export interface DropNamespaceDeps extends SendMessageDeps {
  readonly presence: DropPresence;
  readonly findPrincipal: FindPrincipal;
  readonly observeEvent?: (input: SocketEventObservation) => void;
}

/** Socket đang nối tới phòng còn thảo luận, chờ được báo sang giai đoạn lựa chọn. */
interface PhaseWatch {
  readonly roomId: string;
  readonly discussionEndsAt: Date;
}

/** Mọi người đã đăng nhập; quyền vào phòng kiểm riêng theo tư cách người tham gia. */
const SIGNED_IN = { scope: "system", systemRoles: SYSTEM_ROLES } as const;

export function dropRoomChannel(roomId: string): string {
  return `drop-room:${roomId}`;
}

export function createDropHandlers(nsp: DropNamespace, deps: DropNamespaceDeps) {
  /** Việc còn đang chạy; đóng máy chủ phải chờ xong mới được đóng Redis. */
  const pending = new Set<Promise<unknown>>();
  /**
   * WS-09: mỗi tiến trình chỉ theo dõi socket của mình, nên không ai nhận hai lần dù chạy nhiều tiến
   * trình. Có mục nghĩa là socket mới biết pha DISCUSSING; báo xong hoặc ack đã trả pha sau thì gỡ.
   */
  const phaseWatches = new Map<DropSocket, PhaseWatch>();
  let isClosing = false;

  function track(task: Promise<unknown>): void {
    pending.add(task);
    void task.finally(() => pending.delete(task));
  }

  async function sendRoomState(roomId: string): Promise<void> {
    const sockets = await nsp.in(dropRoomChannel(roomId)).fetchSockets();
    const viewerUserId = sockets[0]?.data.userId;
    if (viewerUserId === undefined) return;
    const found = await deps.store.findSnapshot(roomId, viewerUserId);
    if (found === null) return;
    const onlineIds = await deps.presence.online(found.snapshot.members.map((m) => m.id));
    for (const socket of sockets) {
      const viewerId = socket.data.dropRoom?.participantId;
      if (viewerId === undefined) continue;
      const state = buildDropRoomState({
        snapshot: found.snapshot,
        viewerId,
        onlineIds,
        now: deps.now(),
      });
      socket.emit(DROP_EVENTS.roomState, state);
    }
  }

  /** Nối đuôi theo phòng để bản cũ không đến sau bản mới. */
  const queueRoomState = createKeyedQueue((roomId) =>
    sendRoomState(roomId).catch((error: unknown) => {
      deps.logger.error("[realtime] Không phát được room_state của phòng", error, {
        refs: { room: roomId },
      });
    }),
  );

  function broadcastRoomState(roomId: string): Promise<void> {
    if (isClosing) return Promise.resolve();
    const task = queueRoomState(roomId);
    track(task);
    return task;
  }

  const lifecycle = createDropLifecycle({
    ...deps,
    emit: (roomId, event, payload) => {
      nsp.to(dropRoomChannel(roomId)).emit(event, payload);
    },
    broadcastRoomState,
    evict: async (roomId, participantId) => {
      for (const socket of await nsp.in(dropRoomChannel(roomId)).fetchSockets()) {
        if (socket.data.dropRoom?.participantId === participantId) {
          socket.leave(dropRoomChannel(roomId));
        }
      }
    },
  });

  const messageDeps = {
    ...deps,
    store: { ...deps.store, findMembership: lifecycle.findMembership },
  };

  async function hasSocketInRoom(userId: string, roomId: string): Promise<boolean> {
    const sockets = await nsp.in(dropRoomChannel(roomId)).fetchSockets();
    return sockets.some((socket) => socket.data.userId === userId);
  }

  /** Người này không còn socket nào trong phòng (ở mọi tiến trình) thì gỡ cờ trực tuyến và giữ chỗ. */
  async function leaveRoom(userId: string, room: NonNullable<DropSocketData["dropRoom"]>) {
    if (!(await hasSocketInRoom(userId, room.roomId))) {
      await deps.presence.remove(room.participantId);
      // Tab khác có thể vào phòng giữa hai bước trên và bị xóa mất cờ. Lượt vào phòng vào kênh trước
      // rồi mới đánh dấu, nên kiểm lại sau khi xóa là đủ.
      if (await hasSocketInRoom(userId, room.roomId)) {
        await deps.presence.touch([room.participantId]);
      } else {
        await lifecycle.disconnected({ id: room.participantId, roomId: room.roomId }, () =>
          hasSocketInRoom(userId, room.roomId),
        );
      }
    }
    await broadcastRoomState(room.roomId);
  }

  /** Phòng nhìn từ người vào; người đang giữ chỗ phải qua bước xét hạn 60 giây trước khi đọc phòng. */
  async function findRoomToJoin(roomId: string, userId: string) {
    const found = await deps.store.findSnapshot(roomId, userId);
    if (found === null || found.membership.disconnectedAt === null) return found;
    if ((await lifecycle.findMembership(roomId, userId)) === null) return null;
    return deps.store.findSnapshot(roomId, userId);
  }

  async function joinRoom(socket: DropSocket, roomId: string) {
    const found = await findRoomToJoin(roomId, socket.data.userId);
    if (found === null) throw new ApiError("NOT_FOUND");

    const previous = socket.data.dropRoom;
    socket.data.dropRoom = { roomId, participantId: found.viewerId };
    if (previous !== undefined && previous.roomId !== roomId) {
      phaseWatches.delete(socket);
      await socket.leave(dropRoomChannel(previous.roomId));
      await leaveRoom(socket.data.userId, previous);
    }
    // Vào kênh trước khi đọc tin: tin gửi trong lúc đọc vẫn tới qua message_created (client bỏ bản
    // trùng theo messageId), không có khoảng hở.
    await socket.join(dropRoomChannel(roomId));
    await deps.presence.touch([found.viewerId]);
    // Người đang giữ chỗ (disconnected_at) cần gỡ mốc và có thể hết hạn ngay trong lúc vào. Người không
    // giữ chỗ thì left_at chỉ được ghi sau ít nhất một hạn giữ chỗ (60 giây) tính từ sau lần đọc trên, nên
    // không cần kiểm lại (T-124); lần vào đầu chỉ ghi mốc vào phòng (T-098). Tab khác vừa ngắt và ghi mốc
    // thì lượt đó gỡ khi thấy socket này, muộn nhất lượt quét kế tiếp gỡ vì cờ trực tuyến vừa được đánh dấu
    // ở trên.
    const { disconnectedAt, hasJoined } = found.membership;
    if (disconnectedAt === null) {
      if (!hasJoined) await deps.store.markJoined(found.viewerId);
    } else {
      await lifecycle.reconnected({ id: found.viewerId, roomId });
      // Hết hạn giữ chỗ ngay trong lúc vào: đã ghi left_at thì không được ở lại kênh.
      if ((await deps.store.findMembership(roomId, socket.data.userId)) === null) {
        socket.data.dropRoom = undefined;
        await socket.leave(dropRoomChannel(roomId));
        await deps.presence.remove(found.viewerId);
        throw new ApiError("NOT_FOUND");
      }
    }
    // Ngắt giữa chừng thì lượt disconnect đã chạy trước khi có cờ trực tuyến: gỡ lại.
    if (!socket.connected) await leaveRoom(socket.data.userId, socket.data.dropRoom);

    const [messages, onlineIds] = await Promise.all([
      deps.store.listMessages(roomId),
      deps.presence.online(found.snapshot.members.map((m) => m.id)),
    ]);
    const detail = buildDropRoomDetail({ ...found, onlineIds, now: deps.now() }, messages);
    if (detail.status === "DISCUSSING" && socket.connected) {
      phaseWatches.set(socket, { roomId, discussionEndsAt: new Date(detail.phaseEndsAt) });
    } else {
      phaseWatches.delete(socket);
    }
    return detail;
  }

  async function syncTime(socket: DropSocket, roomId: string) {
    const membership = await lifecycle.findMembership(roomId, socket.data.userId);
    if (membership === null) throw new ApiError("NOT_FOUND");
    const payload = serverTimeOf(dropRoomClock(membership.room, deps.now()), deps.now());
    socket.emit(DROP_EVENTS.serverTime, payload);
    return payload;
  }

  async function sendMessage(socket: DropSocket, body: unknown) {
    const input = parseBody(dropSendMessageSchema, body);
    const { messageId, payload } = await sendDropMessage(messageDeps, socket.data.userId, input);
    if (payload !== null) {
      nsp.to(dropRoomChannel(input.roomId)).emit(DROP_EVENTS.messageCreated, payload);
    }
    return { messageId };
  }

  /** WS-10: cùng dịch vụ với API-51; ack chỉ có `accepted`, không bao giờ nhắc lựa chọn của bên kia. */
  async function submitChoice(socket: DropSocket, body: unknown) {
    const input = parseBody(dropSubmitChoiceSchema, body);
    const result = await deps.store.submitChoice(
      input.roomId,
      socket.data.userId,
      input.choice,
      deps.now(),
    );
    if (result.status === "NOT_FOUND") throw new ApiError("NOT_FOUND");
    if (result.status === "FORBIDDEN") {
      throw new ApiError("FORBIDDEN", {
        message: "Chỉ người có quyền quyết định của phòng được gửi lựa chọn.",
        hint: "Trưởng nhóm và ứng viên chọn thay cho cả hai bên.",
      });
    }
    if (result.status !== "ACCEPTED") throw new ApiError("CHOICE_WINDOW_CLOSED");
    return { accepted: true };
  }

  /**
   * WS-11: phát kết quả cho socket của tiến trình này khi Web hoặc Worker đã chốt phòng. Nội dung dựng
   * riêng cho từng người từ CSDL; `buildDropRoomOutcome` chỉ đính `revealedMembers` và `teamId` khi
   * outcome là `TEAM_FORMED` hoặc `CANDIDATE_JOINED`, còn `CONNECTION_SAVED`/`ENDED` giữ kín danh tính.
   */
  async function sendOutcome(roomId: string): Promise<void> {
    for (const socket of await nsp.local.in(dropRoomChannel(roomId)).fetchSockets()) {
      const found = await deps.store.findOutcome(roomId, socket.data.userId);
      if (found === null || found.result === null) continue;
      socket.emit(DROP_EVENTS.roomOutcome, buildDropRoomOutcome(found.result));
    }
  }

  function deliverOutcome(roomId: string): void {
    if (isClosing) return;
    track(
      sendOutcome(roomId).catch((error: unknown) => {
        deps.logger.error(`[realtime] Không phát được room_outcome của phòng ${roomId}`, error);
      }),
    );
  }

  async function pinMessage(socket: DropSocket, body: unknown) {
    const { roomId, messageId, pinned } = parseBody(dropPinMessageSchema, body);
    const membership = await lifecycle.findMembership(roomId, socket.data.userId);
    if (membership === null) throw new ApiError("NOT_FOUND");
    const { status } = dropRoomClock(membership.room, deps.now());
    if (status !== "DISCUSSING" && status !== "CHOOSING") {
      throw new ApiError("CONFLICT", {
        message: "Phòng đã kết thúc.",
        hint: "Chỉ ghim hoặc bỏ ghim được khi phòng còn mở.",
      });
    }
    const result = await deps.store.setPinned(roomId, messageId, pinned);
    if (result === null) throw new ApiError("NOT_FOUND");
    const payload = { messageId, pinned };
    if (result.hasChanged) {
      nsp.to(dropRoomChannel(roomId)).emit(DROP_EVENTS.messagePinned, payload);
    }
    return payload;
  }

  /** Kiểm lại phiên ở mỗi sự kiện (guard T-029), trả kết quả hoặc lỗi qua ack. */
  function listen(socket: DropSocket, event: string, run: (body: unknown) => Promise<object>) {
    socket.on(event, (...args: unknown[]) => {
      const startedAt = performance.now();
      const last = args.at(-1);
      const ack = typeof last === "function" ? (last as (reply: object) => void) : undefined;
      const body = ack !== undefined && args.length === 1 ? undefined : args[0];
      const correlationId = socket.data.correlationId ?? resolveCorrelationId(null);

      const handled = (async () => {
        const decision = await authorizeSocket(
          socket.data,
          SIGNED_IN,
          deps.findPrincipal,
          deps.now(),
        );
        if (decision !== "ALLOW") {
          const authError = toSocketError(new ApiError("UNAUTHENTICATED"), correlationId);
          ack?.(authError);
          deps.observeEvent?.({
            event: "message",
            operationId: event,
            correlationId,
            status: 401,
            userId: socket.data.userId,
            startedAt,
            errorCode: authError.errorCode,
          });
          socket.disconnect(true);
          return;
        }
        const reply = await run(body);
        ack?.(reply);
        deps.observeEvent?.({
          event: "message",
          operationId: event,
          correlationId,
          status: 200,
          userId: socket.data.userId,
          startedAt,
        });
      })().catch((error: unknown) => {
        if (!(error instanceof ApiError)) {
          deps.logger.error(`[realtime] Lỗi khi xử lý ${event}`, error, { correlationId });
        }
        const socketError = toSocketError(error, correlationId);
        ack?.(socketError);
        deps.observeEvent?.({
          event: "message",
          operationId: event,
          correlationId,
          status: error instanceof ApiError ? error.statusCode : 500,
          userId: socket.data.userId,
          startedAt,
          errorCode: socketError.errorCode,
        });
      });
      track(handled);
    });
  }

  function onConnection(socket: DropSocket): void {
    // join_room của cùng một socket chạy lần lượt, để socket không nằm trong hai phòng.
    let joining: Promise<unknown> = Promise.resolve();
    listen(socket, DROP_EVENTS.joinRoom, async (body) => {
      const { roomId } = parseBody(dropRoomRefSchema, body);
      const turn = joining.then(() => joinRoom(socket, roomId));
      joining = turn.catch(() => undefined);
      const detail = await turn;
      // Phát sau ack của người vào, không để ack chờ lượt phát cho cả phòng.
      setImmediate(() => void broadcastRoomState(roomId));
      return detail;
    });
    listen(socket, DROP_EVENTS.syncTime, (body) =>
      syncTime(socket, parseBody(dropRoomRefSchema, body).roomId),
    );
    listen(socket, DROP_EVENTS.sendMessage, (body) => sendMessage(socket, body));
    listen(socket, DROP_EVENTS.pinMessage, (body) => pinMessage(socket, body));
    listen(socket, DROP_EVENTS.submitChoice, (body) => submitChoice(socket, body));
    socket.on("disconnect", () => {
      phaseWatches.delete(socket);
      const room = socket.data.dropRoom;
      // Đang đóng máy chủ thì không đụng Redis nữa: cờ trực tuyến tự hết hạn.
      if (room === undefined || isClosing) return;
      track(
        leaveRoom(socket.data.userId, room).catch((error: unknown) => {
          deps.logger.error("[realtime] Không cập nhật được trạng thái khi rời phòng", error, {
            correlationId: socket.data.correlationId,
            refs: { room: room.roomId },
          });
        }),
      );
    });
  }

  /**
   * Mỗi chu kỳ: gia hạn cờ trực tuyến và phát server_time cho socket của tiến trình này (WS-03).
   * Tiến trình khác tự phát cho socket của nó, nên không ai nhận hai lần.
   */
  async function syncRooms(): Promise<void> {
    const sockets = await nsp.local.fetchSockets();
    const rooms = sockets.flatMap((socket) => socket.data.dropRoom ?? []);
    if (rooms.length === 0) return;
    await deps.presence.touch([...new Set(rooms.map((room) => room.participantId))]);
    const timings = await deps.store.findRoomTimings([...new Set(rooms.map((r) => r.roomId))]);
    const now = deps.now();
    for (const timing of timings) {
      const clock = dropRoomClock(timing, now);
      if (clock.status !== "DISCUSSING" && clock.status !== "CHOOSING") continue;
      nsp.local
        .to(dropRoomChannel(timing.id))
        .emit(DROP_EVENTS.serverTime, serverTimeOf(clock, now));
    }
  }

  /**
   * WS-09: báo socket của tiến trình này khi phòng hết 8 phút thảo luận. Mốc đã nhớ từ lúc vào phòng nên
   * lượt quét chỉ đọc CSDL khi có phòng tới mốc, để biết phòng chưa kết thúc sớm hay đóng.
   */
  async function announceChoosing(): Promise<void> {
    const now = deps.now();
    const due = [...phaseWatches].filter(([, watch]) => watch.discussionEndsAt <= now);
    if (due.length === 0) return;
    const timings = await deps.store.findRoomTimings([...new Set(due.map(([, w]) => w.roomId))]);
    const clocks = new Map(timings.map((timing) => [timing.id, dropRoomClock(timing, now)]));
    for (const [socket, watch] of due) {
      // Trong lúc đọc CSDL socket có thể đã ngắt, đổi phòng hoặc vào lại và biết pha mới qua ack.
      if (phaseWatches.get(socket) !== watch) continue;
      phaseWatches.delete(socket);
      const clock = clocks.get(watch.roomId);
      if (clock?.status !== "CHOOSING" || !socket.rooms.has(dropRoomChannel(watch.roomId)))
        continue;
      socket.emit(DROP_EVENTS.phaseChanged, {
        phase: clock.status,
        phaseEndsAt: clock.phaseEndsAt.toISOString(),
      });
    }
  }

  /** Việc định kỳ: bỏ qua khi đang đóng, và để close() chờ lượt đang chạy. Lỗi trả về cho nơi gọi. */
  function periodic(run: () => Promise<void>): () => Promise<void> {
    return () => {
      if (isClosing) return Promise.resolve();
      const task = run();
      track(task.catch(() => undefined));
      return task;
    };
  }

  const tick = periodic(async () => {
    await syncRooms();
    await lifecycle.detectLost();
  });

  const sweep = periodic(async () => {
    // Lỗi báo pha không được chặn việc dọn phòng; mục còn trong phaseWatches nên lượt sau thử lại.
    await announceChoosing().catch((error: unknown) => {
      deps.logger.error("[realtime] Không báo được phòng chuyển sang giai đoạn lựa chọn", error);
    });
    await lifecycle.sweep();
  });

  /** Ngừng nhận việc dọn phòng mới và chờ việc đang chạy xong. */
  async function close(): Promise<void> {
    isClosing = true;
    while (pending.size > 0) await Promise.allSettled([...pending]);
  }

  return { onConnection, tick, sweep, close, deliverOutcome };
}

function serverTimeOf(clock: ReturnType<typeof dropRoomClock>, now: Date) {
  return {
    serverTime: now.toISOString(),
    phaseEndsAt: clock.phaseEndsAt.toISOString(),
    remainingSeconds: clock.remainingSeconds,
  };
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
