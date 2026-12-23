// Ghi CSDL cho vòng đời phòng thảo luận (T-071). Mọi lệnh đổi trạng thái đều có điều kiện, nên nhiều tiến
// trình cùng quét thì chỉ một bên thành công và chỉ bên đó phát sự kiện.
import { dropReconnectDeadline } from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

const USER_KIND = "USER";
const PROMPT_KIND = "SYSTEM_PROMPT";

/** Phòng còn trong 8 phút thảo luận; qua mốc thì việc giữ chỗ và gợi mở dừng lại. */
function discussing(at: Date) {
  return { status: "DISCUSSING", discussionEndsAt: { gt: at } } satisfies Prisma.DropRoomWhereInput;
}

/** Không có tin người dùng từ `since`. Câu gợi mở vừa hiện cũng tính lại 90 giây, để không hỏi dồn. */
function silentSince(since: Date) {
  return {
    createdAt: { lt: since },
    messages: { none: { kind: { in: [USER_KIND, PROMPT_KIND] }, createdAt: { gte: since } } },
  } satisfies Prisma.DropRoomWhereInput;
}

export interface NewDropPrompt {
  readonly messageId: string;
  readonly roomId: string;
  /** Số câu đã hiện lúc đọc phòng. */
  readonly cursor: number;
  readonly text: string;
  readonly at: Date;
  readonly since: Date;
  readonly purgeAfter: Date;
}

export function createPrismaLifecycleStore(prisma: PrismaClient) {
  /**
   * Ghi lần vào phòng đầu tiên; các lần sau không đổi gì. Worker khởi tạo joined_at = matched_at. Dùng
   * đồng hồ CSDL chung cho các máy Realtime.
   */
  async function markJoined(participantId: string): Promise<void> {
    await prisma.$executeRaw`
      UPDATE drop_participants AS p
      SET joined_at = GREATEST(clock_timestamp(), s.matched_at + interval '1 millisecond')
      FROM drop_sessions AS s
      WHERE p.id = ${participantId}::uuid AND p.session_id = s.id
        AND p.left_at IS NULL AND p.joined_at = s.matched_at
        AND s.status = 'DISCUSSING'
    `;
  }

  return {
    markJoined,

    /** Bắt đầu giữ chỗ; trả bí danh, `null` khi đã ghi trước đó, đã rời hoặc phòng hết giờ thảo luận. */
    markDisconnected: async (participantId: string, at: Date): Promise<string | null> => {
      const [row] = await prisma.dropParticipant.updateManyAndReturn({
        where: { id: participantId, leftAt: null, disconnectedAt: null, room: discussing(at) },
        data: { disconnectedAt: at },
        select: { alias: true },
      });
      return row?.alias ?? null;
    },

    /** Kết thúc giữ chỗ vì đã vào lại; trả bí danh, `null` khi không ở trạng thái mất kết nối. */
    markReconnected: async (participantId: string): Promise<string | null> => {
      await markJoined(participantId);
      const [row] = await prisma.dropParticipant.updateManyAndReturn({
        where: { id: participantId, leftAt: null, disconnectedAt: { not: null } },
        data: { disconnectedAt: null },
        select: { alias: true },
      });
      return row?.alias ?? null;
    },

    /** Người chưa rời ở các phòng đang thảo luận. */
    findDiscussingParticipants: (at: Date, options: { readonly isDisconnected: boolean }) =>
      prisma.dropParticipant.findMany({
        where: {
          leftAt: null,
          disconnectedAt: options.isDisconnected ? { not: null } : null,
          room: options.isDisconnected
            ? { status: "DISCUSSING", choiceEndsAt: { gt: at } }
            : discussing(at),
        },
        select: { id: true, roomId: true, disconnectedAt: true },
      }),

    /**
     * Hết hạn giữ chỗ: ghi left_at, và nếu là người có quyền quyết định thì đóng phòng trong cùng
     * transaction. `null` khi người đó vừa vào lại hoặc tiến trình khác đã xử lý.
     */
    expireReconnect: async (participantId: string, disconnectedAt: Date, at: Date) => {
      const deadline = dropReconnectDeadline(disconnectedAt);
      if (at <= deadline) return null;
      // Lượt quét có thể chạy trễ qua mốc chuyển pha. Xét hạn thực của lần mất kết nối này.
      const room = { ...discussing(deadline), choiceEndsAt: { gt: at } };
      return prisma.$transaction(async (tx) => {
        const [left] = await tx.dropParticipant.updateManyAndReturn({
          where: {
            id: participantId,
            leftAt: null,
            disconnectedAt,
            room,
          },
          data: { leftAt: at },
          select: { roomId: true, isDecider: true },
        });
        if (left === undefined) return null;
        if (!left.isDecider) return { hasEndedRoom: false };
        const { count } = await tx.dropRoom.updateMany({
          where: { id: left.roomId, ...room },
          data: { status: "ENDED_EARLY", closedAt: at },
        });
        return { hasEndedRoom: count > 0 };
      });
    },

    findSilentRooms: async (at: Date, since: Date) => {
      const rooms = await prisma.dropRoom.findMany({
        where: { ...discussing(at), ...silentSince(since) },
        select: {
          id: true,
          promptCursor: true,
          session: { select: { competition: { select: { dropPromptQuestions: true } } } },
        },
      });
      return rooms.map((room) => ({
        id: room.id,
        promptCursor: room.promptCursor,
        questions: room.session.competition.dropPromptQuestions,
      }));
    },

    /** Tăng prompt_cursor rồi lưu câu gợi mở; `false` khi có người vừa nhắn hoặc tiến trình khác đã hỏi. */
    createPrompt: (prompt: NewDropPrompt): Promise<boolean> =>
      prisma.$transaction(async (tx) => {
        const { count } = await tx.dropRoom.updateMany({
          where: {
            id: prompt.roomId,
            promptCursor: prompt.cursor,
            ...discussing(prompt.at),
            ...silentSince(prompt.since),
          },
          data: { promptCursor: { increment: 1 } },
        });
        if (count === 0) return false;
        await tx.dropMessage.create({
          data: {
            id: prompt.messageId,
            roomId: prompt.roomId,
            kind: PROMPT_KIND,
            body: prompt.text,
            createdAt: prompt.at,
            purgeAfter: prompt.purgeAfter,
          },
        });
        return true;
      }),

    /** `null` khi tin không thuộc phòng hoặc đang tạm ẩn (QT11). */
    setPinned: async (roomId: string, messageId: string, isPinned: boolean) => {
      const visible = { id: messageId, roomId, isHidden: false };
      const { count } = await prisma.dropMessage.updateMany({
        where: { ...visible, isPinned: !isPinned },
        data: { isPinned },
      });
      if (count > 0) return { hasChanged: true };
      const found = await prisma.dropMessage.findFirst({ where: visible, select: { id: true } });
      return found === null ? null : { hasChanged: false };
    },
  };
}
