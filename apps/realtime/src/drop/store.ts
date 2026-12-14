// Đọc ghi CSDL cho phòng thảo luận (T-070). Truy vấn dùng chung với Web nằm ở @ud-nexus/db.
import { CONSENT_POLICY_VERSION, type DropRoomTiming } from "@ud-nexus/core";
import {
  findDropRoomMembership,
  findDropRoomSnapshot,
  listDropRoomMessages,
  type PrismaClient,
} from "@ud-nexus/db";

const CHAT_HISTORY_PURPOSE = "CHAT_HISTORY";
const USER_MESSAGE_KIND = "USER";

export interface DropSender {
  readonly accountStatus: string;
  readonly anonRestrictedUntil: Date | null;
  /** Đã chấp thuận CHAT_HISTORY ở phiên bản điều khoản hiện hành và chưa rút (QT12). */
  readonly hasChatConsent: boolean;
}

export interface NewDropMessage {
  readonly roomId: string;
  readonly participantId: string;
  readonly body: string;
  readonly createdAt: Date;
  readonly purgeAfter: Date;
}

export function createPrismaDropStore(prisma: PrismaClient) {
  return {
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

    createMessage: (message: NewDropMessage) =>
      prisma.dropMessage.create({
        data: { ...message, kind: USER_MESSAGE_KIND },
        select: { id: true },
      }),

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
