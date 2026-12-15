// Đọc ghi CSDL cho phòng thảo luận (T-070). Truy vấn dùng chung với Web nằm ở @ud-nexus/db.
import { CONSENT_POLICY_VERSION, type DropRoomTiming } from "@ud-nexus/core";
import {
  findDropRoomMembership,
  findDropRoomSnapshot,
  listDropRoomMessages,
  type PrismaClient,
} from "@ud-nexus/db";

import { createPrismaLifecycleStore } from "./lifecycle-store";

const CHAT_HISTORY_PURPOSE = "CHAT_HISTORY";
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

export function createPrismaDropStore(prisma: PrismaClient) {
  return {
    ...createPrismaLifecycleStore(prisma),

    findMembership: (roomId: string, userId: string) =>
      findDropRoomMembership(prisma, roomId, userId),
    findSnapshot: (roomId: string, userId: string) => findDropRoomSnapshot(prisma, roomId, userId),
    listMessages: (roomId: string) => listDropRoomMessages(prisma, roomId),

    findSender: async (userId: string): Promise<DropSender | null> => {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          accountStatus: true,
          anonRestrictedUntil: true,
          consentRecords: {
            where: {
              purpose: CHAT_HISTORY_PURPOSE,
              policyVersion: CONSENT_POLICY_VERSION,
              withdrawnAt: null,
            },
            select: { id: true },
            take: 1,
          },
        },
      });
      if (user === null) return null;
      const { consentRecords, ...account } = user;
      return { ...account, hasChatConsent: consentRecords.length > 0 };
    },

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
