// Vòng đời phòng thảo luận (N03, WS-05, WS-06, WS-08, WS-12, T-071): giữ chỗ 60 giây khi mất kết nối, kết
// thúc sớm khi người có quyền quyết định rời phòng, câu hỏi gợi mở khi im lặng 90 giây.
import {
  DROP_EVENTS,
  DROP_SILENCE_MS,
  dropMessagePurgeAfter,
  dropReconnectDeadline,
  nextDropPrompt,
  toDropMessagePayload,
  type LogContext,
} from "@ud-nexus/core";

import type { DropPresence } from "./presence";
import type { DropStore } from "./store";
import { uuidV7 } from "./uuid-v7";

export interface DropLifecycleDeps {
  readonly store: DropStore;
  readonly presence: DropPresence;
  readonly now: () => Date;
  readonly logger: {
    readonly error: (message: string, error?: unknown, context?: LogContext) => void;
  };
  /** Phát cho cả phòng, ở mọi tiến trình. */
  readonly emit: (roomId: string, event: string, payload: object) => void;
  readonly broadcastRoomState: (roomId: string) => Promise<void>;
  /** Gỡ mọi socket của người đã rời khỏi kênh phòng. */
  readonly evict: (roomId: string, participantId: string) => Promise<void>;
}

interface Member {
  readonly id: string;
  readonly roomId: string;
}

const before = (at: Date, ms: number) => new Date(at.getTime() - ms);

export function createDropLifecycle(deps: DropLifecycleDeps) {
  const { store, presence, emit } = deps;

  async function reconnected({ id, roomId }: Member): Promise<void> {
    const alias = await store.markReconnected(id);
    if (alias === null) return;
    emit(roomId, DROP_EVENTS.participantRejoined, { alias, reconnectDeadline: null });
  }

  /** `isBack` kiểm sau khi ghi: tab khác có thể vừa vào phòng trước lúc ghi nên không tự xóa mốc này. */
  async function disconnected(
    { id, roomId }: Member,
    isBack: () => Promise<boolean>,
  ): Promise<void> {
    const at = deps.now();
    const alias = await store.markDisconnected(id, at);
    if (alias === null) return;
    if (await isBack()) {
      await store.markReconnected(id);
      return;
    }
    emit(roomId, DROP_EVENTS.participantLeft, {
      alias,
      reconnectDeadline: dropReconnectDeadline(at).toISOString(),
    });
  }

  async function expire({ id, roomId }: Member, disconnectedAt: Date, at: Date): Promise<void> {
    const result = await store.expireReconnect(id, disconnectedAt, at);
    if (result === null) return;
    await deps.evict(roomId, id);
    if (result.hasEndedRoom) emit(roomId, DROP_EVENTS.roomEndedEarly, { reason: "PEER_LEFT" });
    await deps.broadcastRoomState(roomId);
  }

  // Kiểm trước khi vào kênh và ghi Redis. Lượt quét có thể chưa chạy ngay khi hết hạn.
  async function findMembership(roomId: string, userId: string) {
    const member = await store.findMembership(roomId, userId);
    if (!member?.disconnectedAt) return member;
    const at = deps.now();
    if (at <= dropReconnectDeadline(member.disconnectedAt)) return member;
    await expire({ id: member.participantId, roomId }, member.disconnectedAt, at);
    // Một tiến trình khác có thể đã xử lý, hoặc phòng đã sang giai đoạn chọn.
    return store.findMembership(roomId, userId);
  }

  async function prompt(
    room: Awaited<ReturnType<DropStore["findSilentRooms"]>>[number],
    at: Date,
    since: Date,
  ): Promise<void> {
    const question = nextDropPrompt(room.questions, room.promptCursor);
    if (question === null) return;
    const messageId = uuidV7(at);
    const isCreated = await store.createPrompt({
      messageId,
      roomId: room.id,
      cursor: room.promptCursor,
      text: question.text,
      at,
      since,
      purgeAfter: dropMessagePurgeAfter(at),
    });
    if (!isCreated) return;
    const row = { id: messageId, body: question.text, createdAt: at, alias: null };
    emit(
      room.id,
      DROP_EVENTS.messageCreated,
      toDropMessagePayload({ ...row, kind: "SYSTEM_PROMPT" }),
    );
    emit(room.id, DROP_EVENTS.systemPrompt, question);
  }

  /** Một phòng lỗi không được chặn các phòng khác; lượt quét sau thử lại. */
  async function guarded(roomId: string, task: Promise<void>): Promise<void> {
    try {
      await task;
    } catch (error) {
      deps.logger.error("[realtime] Không cập nhật được vòng đời phòng", error, {
        refs: { room: roomId },
      });
    }
  }

  async function sweepDisconnected(): Promise<void> {
    const members = await store.findDiscussingParticipants(deps.now(), { isDisconnected: true });
    const online = await presence.online(members.map((member) => member.id));
    for (const member of members) {
      // Cờ trực tuyến thắng mốc mất kết nối: Redis chậm không được đẩy người đang nối ra khỏi phòng.
      if (!member.disconnectedAt) continue;
      const task = online.has(member.id)
        ? reconnected(member)
        : expire(member, member.disconnectedAt, deps.now());
      await guarded(member.roomId, task);
    }
  }

  async function sweepSilent(): Promise<void> {
    const at = deps.now();
    const since = before(at, DROP_SILENCE_MS);
    for (const room of await store.findSilentRooms(at, since)) {
      await guarded(room.id, prompt(room, at, since));
    }
  }

  /** Mỗi giây, ở mọi tiến trình. */
  async function sweep(): Promise<void> {
    await sweepDisconnected();
    await sweepSilent();
  }

  /** Người từng vào phòng mà mất cờ trực tuyến không qua sự kiện disconnect (tiến trình giữ socket chết). */
  async function detectLost(): Promise<void> {
    const members = await store.findDiscussingParticipants(deps.now(), { isDisconnected: false });
    const lost = await presence.lost(members.map((member) => member.id));
    for (const member of members) {
      if (!lost.has(member.id)) continue;
      const isBack = async () => (await presence.online([member.id])).size > 0;
      await guarded(member.roomId, disconnected(member, isBack));
    }
  }

  return { findMembership, reconnected, disconnected, sweep, detectLost };
}
