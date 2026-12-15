// Truy vấn dùng chung cho kênh FEED của Bảng tin (T-104): Web (API-65) và Realtime (WS-13, WS-14) cùng
// đọc dữ kiện một cách để không lệch điều kiện chặn bí danh hay quyền hai bên. Chỉ truy cập dữ liệu;
// quyết định gửi được hay không nằm ở `sendFeedChannelMessage` của @ud-nexus/core. db không phụ thuộc
// core nên các kiểu dưới đây khai báo lại, khớp cấu trúc với cổng của core.
import type { PrismaClient } from "./client";
import type { Prisma } from "./generated/prisma/client";

export interface FeedChannelRow {
  readonly id: string;
  readonly postId: string;
  readonly status: string;
  readonly requestExpiresAt: Date;
  readonly expiresAt: Date | null;
  readonly revealDeadline: Date | null;
}

export interface FeedChannelAccess {
  readonly channel: FeedChannelRow;
  readonly isBlocked: boolean;
  readonly sender: { readonly accountStatus: string; readonly anonRestrictedUntil: Date | null };
  readonly senderAlias: string;
}

const FALLBACK_ALIAS = "Ẩn danh";

type Db = PrismaClient | Prisma.TransactionClient;

/** Kênh và quyền của một người; `null` khi người này không phải chủ bài hay người bình luận của kênh. */
export async function findFeedChannelAccess(
  db: Db,
  channelId: string,
  userId: string,
): Promise<FeedChannelAccess | null> {
  const channel = await db.feedConnection.findFirst({
    where: { id: channelId, OR: [{ posterId: userId }, { commenterId: userId }] },
  });
  if (channel === null) return null;
  const peerId = channel.posterId === userId ? channel.commenterId : channel.posterId;
  const [block, sender, alias] = await Promise.all([
    db.aliasBlock.findFirst({
      where: {
        OR: [
          { blockerId: userId, blockedUserId: peerId },
          { blockerId: peerId, blockedUserId: userId },
        ],
      },
      select: { id: true },
    }),
    db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { accountStatus: true, anonRestrictedUntil: true },
    }),
    db.feedAlias.findUnique({
      where: { postId_userId: { postId: channel.postId, userId } },
      select: { alias: true },
    }),
  ]);
  return {
    channel,
    isBlocked: block !== null,
    sender,
    senderAlias: alias?.alias ?? FALLBACK_ALIAS,
  };
}

/** Giao dịch gửi tin: khóa dòng kênh để gửi, đóng, rời kênh xếp hàng với nhau. */
export function createPrismaFeedChannelStore(prisma: PrismaClient) {
  return {
    transaction<T>(
      channelId: string,
      userId: string,
      run: (tx: {
        readonly facts: {
          readonly id: string;
          readonly status: string;
          readonly requestExpiresAt: Date;
          readonly expiresAt: Date | null;
          readonly revealDeadline: Date | null;
          readonly isBlocked: boolean;
          readonly sender: {
            readonly accountStatus: string;
            readonly anonRestrictedUntil: Date | null;
          };
          readonly senderAlias: string;
        } | null;
        findMessage(id: string): Promise<{ id: string; body: string; createdAt: Date } | null>;
        createMessage(data: {
          readonly body: string;
          readonly createdAt: Date;
          readonly purgeAfter: Date;
        }): Promise<{ id: string; body: string; createdAt: Date }>;
      }) => Promise<T>,
    ): Promise<T> {
      return prisma.$transaction(async (db) => {
        await db.$queryRaw`SELECT id FROM feed_connections WHERE id = ${channelId}::uuid FOR UPDATE`;
        const access = await findFeedChannelAccess(db, channelId, userId);
        return run({
          facts:
            access === null
              ? null
              : {
                  ...access.channel,
                  isBlocked: access.isBlocked,
                  sender: access.sender,
                  senderAlias: access.senderAlias,
                },
          findMessage: (id) =>
            db.feedConnectionMessage.findFirst({
              where: { id, connectionId: channelId, senderId: userId },
              select: { id: true, body: true, createdAt: true },
            }),
          createMessage: (data) =>
            db.feedConnectionMessage.create({
              data: { connectionId: channelId, senderId: userId, ...data },
              select: { id: true, body: true, createdAt: true },
            }),
        });
      });
    },
  };
}
