// Truy vấn đọc phòng thảo luận, dùng chung cho Web (API-50) và Realtime (WS-01 → WS-05, T-070).
// Lệch điều kiện giữa hai nơi là lỗi lộ dữ liệu, nên viết một lần ở đây. Chỉ trả dữ liệu; quyết định
// cho phép hay từ chối và việc chọn trường trả ra nằm ở @ud-nexus/core.
import type { PrismaClient } from "./generated/prisma/client";

/** Người đã rời phòng (left_at) không còn là thành viên. */
function activeMembership(roomId: string, userId: string) {
  // Phòng thử được ghi trước để có thể mở đúng giờ sau khi ghép.
  return { roomId, userId, leftAt: null, session: { status: { not: "MATCHING" } } };
}

const ROOM_TIMING_SELECT = {
  status: true,
  discussionEndsAt: true,
  choiceEndsAt: true,
  closedAt: true,
} as const;

/** Tư cách của `userId` trong phòng và mốc giờ phòng; `null` khi không phải thành viên. */
export async function findDropRoomMembership(db: PrismaClient, roomId: string, userId: string) {
  const participant = await db.dropParticipant.findFirst({
    where: activeMembership(roomId, userId),
    select: { id: true, disconnectedAt: true, alias: true, room: { select: ROOM_TIMING_SELECT } },
  });
  return participant === null
    ? null
    : {
        participantId: participant.id,
        disconnectedAt: participant.disconnectedAt,
        alias: participant.alias,
        room: participant.room,
      };
}

/**
 * Phòng cùng mọi người trong phòng, nhìn từ `userId`; `null` khi không phải thành viên. Không đọc
 * user_id, họ tên, email hay trường của ai.
 */
export async function findDropRoomSnapshot(db: PrismaClient, roomId: string, userId: string) {
  const viewer = await db.dropParticipant.findFirst({
    where: activeMembership(roomId, userId),
    select: { id: true },
  });
  if (viewer === null) return null;

  const room = await db.dropRoom.findUniqueOrThrow({
    where: { id: roomId },
    select: {
      id: true,
      kind: true,
      ...ROOM_TIMING_SELECT,
      participants: {
        select: {
          id: true,
          alias: true,
          side: true,
          isDecider: true,
          registration: { select: { statement: true, rejectReason: true } },
        },
      },
      messages: {
        where: { isPinned: true, isHidden: false },
        select: { id: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  });
  const { participants, messages, ...rest } = room;
  return {
    viewerId: viewer.id,
    snapshot: {
      ...rest,
      members: participants.map(({ registration, ...participant }) => ({
        ...participant,
        statement: registration?.statement ?? null,
        filterReasons: registration?.rejectReason ?? [],
      })),
      pinnedMessageIds: messages.map((message) => message.id),
    },
  };
}

/** Tin của phòng theo thứ tự gửi, bỏ tin đang tạm ẩn vì bị báo cáo (QT11). */
export async function listDropRoomMessages(db: PrismaClient, roomId: string) {
  const messages = await db.dropMessage.findMany({
    where: { roomId, isHidden: false },
    select: {
      id: true,
      kind: true,
      body: true,
      createdAt: true,
      participant: { select: { alias: true } },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return messages.map(({ participant, ...message }) => ({
    ...message,
    alias: participant?.alias ?? null,
  }));
}
