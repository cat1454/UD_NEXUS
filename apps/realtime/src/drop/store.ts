// Đọc ghi CSDL cho phòng thảo luận (T-070). Truy vấn dùng chung với Web nằm ở @ud-nexus/db.
import {
  activeChatHistoryConsentFilter,
  isDropChoiceWindowOpen,
  type DropRoomTiming,
} from "@ud-nexus/core";
import {
  findDropRoomMembership,
  findDropRoomOutcome,
  submitDropChoice,
  type DropChoiceValue,
  findDropRoomSnapshot,
  listDropRoomMessages,
  type PrismaClient,
} from "@ud-nexus/db";

import { createPrismaLifecycleStore } from "./lifecycle-store";

const USER_MESSAGE_KIND = "USER";

export interface DropSender {
  readonly accountStatus: string;
  readonly anonRestrictedUntil: Date | null;
  /** Đã chấp thuận CHAT_HISTORY ở phiên bản điều khoản hiện hành và chưa rút (QT12). */
  readonly hasChatConsent: boolean;
}

export interface NewDropMessage {
  /** Cấp trước khi lưu để gửi lại không tạo bản trùng. */
  readonly id: string;
  readonly roomId: string;
  readonly participantId: string;
  readonly body: string;
  readonly createdAt: Date;
  readonly purgeAfter: Date;
}

interface SenderRow {
  readonly accountStatus: string;
  readonly anonRestrictedUntil: Date | null;
  readonly hasChatConsent: boolean;
}

/**
 * Trạng thái tài khoản và chấp thuận CHAT_HISTORY trong một truy vấn (mỗi tin nhắn gọi một lần, T-124);
 * Prisma tách quan hệ `consentRecords` thành truy vấn thứ hai. Điều kiện lấy từ
 * `activeChatHistoryConsentFilter` để Web, Realtime và Worker vẫn lọc cùng một cách.
 */
async function findSender(prisma: PrismaClient, userId: string): Promise<DropSender | null> {
  const { purpose, policyVersion } = activeChatHistoryConsentFilter();
  const rows = await prisma.$queryRaw<SenderRow[]>`
    SELECT u.account_status AS "accountStatus", u.anon_restricted_until AS "anonRestrictedUntil",
           EXISTS (
             SELECT 1 FROM consent_records c
             WHERE c.user_id = u.id AND c.purpose = ${purpose}
               AND c.policy_version = ${policyVersion} AND c.withdrawn_at IS NULL
           ) AS "hasChatConsent"
    FROM users u
    WHERE u.id = ${userId}::uuid`;
  return rows[0] ?? null;
}

export function createPrismaDropStore(prisma: PrismaClient) {
  return {
    ...createPrismaLifecycleStore(prisma),

    findMembership: (roomId: string, userId: string) =>
      findDropRoomMembership(prisma, roomId, userId),
    findSnapshot: (roomId: string, userId: string) => findDropRoomSnapshot(prisma, roomId, userId),
    /** WS-10, cùng dịch vụ với API-51. */
    submitChoice: (roomId: string, userId: string, choice: DropChoiceValue, now: Date) =>
      submitDropChoice(
        prisma,
        { roomId, userId, choice, now },
        { isChoiceWindowOpen: isDropChoiceWindowOpen },
      ),
    findOutcome: (roomId: string, userId: string) => findDropRoomOutcome(prisma, roomId, userId),
    listMessages: (roomId: string) => listDropRoomMessages(prisma, roomId),

    findSender: (userId: string): Promise<DropSender | null> => findSender(prisma, userId),

    hasMessage: async (messageId: string): Promise<boolean> =>
      (await prisma.dropMessage.findUnique({ where: { id: messageId }, select: { id: true } })) !==
      null,

    /** `false` khi tin mang id này đã được lưu. */
    createMessage: async (message: NewDropMessage): Promise<boolean> => {
      const { count } = await prisma.dropMessage.createMany({
        data: [{ ...message, kind: USER_MESSAGE_KIND }],
        skipDuplicates: true,
      });
      return count === 1;
    },

    findRoomTimings: (roomIds: readonly string[]): Promise<(DropRoomTiming & { id: string })[]> =>
      prisma.dropRoom.findMany({
        where: { id: { in: [...roomIds] } },
        select: {
          id: true,
          status: true,
          discussionEndsAt: true,
          choiceEndsAt: true,
          closedAt: true,
        },
      }),
  };
}

export type DropStore = ReturnType<typeof createPrismaDropStore>;
