// Adapter kênh SAVED (kết nối ẩn danh 7 ngày sau Phiên ghép đội) cho namespace /connections (N04, QT1,
// QT5, QT11, QT12, T-100). Chính sách thời hạn 7 ngày, hai bên hợp lệ, lọc nội dung và chống gửi trùng
// nằm trong @ud-nexus/core và @ud-nexus/db, dùng chung với API-54; ở đây chỉ nối chúng vào adapter.
import {
  activeChatHistoryConsentFilter,
  createSavedClaimPorts,
  effectiveSavedStatus,
  savedStatusPayload,
  sendSavedConnectionMessage,
  type MessageClaimRedis,
  type SavedMessagePorts,
} from "@ud-nexus/core";
import {
  createSavedMessage,
  findSavedConnectionAccess,
  hasSavedMessage,
  type PrismaClient,
} from "@ud-nexus/db";

import type { ConnectionChannelAdapter } from "./adapter";

export interface SavedAdapterDeps {
  readonly prisma: PrismaClient;
  readonly redis: MessageClaimRedis;
}

function createPorts({ prisma, redis }: SavedAdapterDeps): SavedMessagePorts {
  return {
    ...createSavedClaimPorts(redis),
    findAccess: (connectionId, userId) => findSavedConnectionAccess(prisma, connectionId, userId),
    findSender: async (userId) => {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          accountStatus: true,
          anonRestrictedUntil: true,
          consentRecords: {
            where: activeChatHistoryConsentFilter(),
            select: { id: true },
            take: 1,
          },
        },
      });
      if (user === null) return null;
      const { consentRecords, ...account } = user;
      return { ...account, hasChatConsent: consentRecords.length > 0 };
    },
    hasMessage: (messageId) => hasSavedMessage(prisma, messageId),
    createMessage: (message) => createSavedMessage(prisma, message),
  };
}

export function createSavedConnectionAdapter(deps: SavedAdapterDeps): ConnectionChannelAdapter {
  const ports = createPorts(deps);
  return {
    channelType: "SAVED",
    authorizeJoin: async (channelId, userId, now) => {
      const access = await ports.findAccess(channelId, userId);
      if (access === null) return null;
      return {
        // Hết hạn hoặc đã đóng: vẫn vào phòng để nhận channel_status_changed, nhưng không gửi được.
        isReadOnly: effectiveSavedStatus(access, now) !== "OPEN",
        status: savedStatusPayload(access.connectionId, access, now),
      };
    },
    sendMessage: async (request) => {
      const sent = await sendSavedConnectionMessage(ports, {
        channelId: request.channelId,
        userId: request.userId,
        clientMsgId: request.clientMsgId,
        text: request.text,
        now: request.now,
      });
      if (sent.payload === null) return { ...sent, recipientIds: [] };
      const access = await findSavedConnectionAccess(
        deps.prisma,
        request.channelId,
        request.userId,
      );
      return { ...sent, recipientIds: access === null ? [] : [access.peerUserId] };
    },
    readStatus: async (channelId, userId, now) => {
      const access = await ports.findAccess(channelId, userId);
      return access === null ? null : savedStatusPayload(access.connectionId, access, now);
    },
  };
}
