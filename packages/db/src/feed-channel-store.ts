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
  /** Bài còn VISIBLE (không bị ẩn do báo cáo hay đã gỡ). */
  readonly isPostVisible: boolean;
  readonly sender: {
    readonly accountStatus: string;
    readonly anonRestrictedUntil: Date | null;
    readonly hasChatConsent: boolean;
  };
  readonly senderAlias: string;
}

const FALLBACK_ALIAS = "Ẩn danh";

export interface ActiveConsentQuery {
  readonly purpose: string;
  readonly policyVersion: string;
  readonly withdrawnAt: null;
}

type Db = PrismaClient | Prisma.TransactionClient;

/** Kênh và quyền của một người; `null` khi người này không phải chủ bài hay người bình luận của kênh. */
export async function findFeedChannelAccess(
  db: Db,
  channelId: string,
  userId: string,
  chatConsentFilter?: ActiveConsentQuery,
): Promise<FeedChannelAccess | null> {
  const channel = await db.feedConnection.findFirst({
    where: { id: channelId, OR: [{ posterId: userId }, { commenterId: userId }] },
  });
  if (channel === null) return null;
  const peerId = channel.posterId === userId ? channel.commenterId : channel.posterId;
  // Chạy tuần tự để an toàn cả khi `db` là TransactionClient (1 kết nối pg duy nhất, tránh cảnh báo pg@9).
  const block = await db.aliasBlock.findFirst({
    where: {
      OR: [
        { blockerId: userId, blockedUserId: peerId },
        { blockerId: peerId, blockedUserId: userId },
      ],
    },
    select: { id: true },
  });
  const post = await db.feedPost.findUnique({
    where: { id: channel.postId },
    select: { status: true },
  });
  const sender = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      accountStatus: true,
      anonRestrictedUntil: true,
      ...(chatConsentFilter
        ? {
            consentRecords: {
              where: chatConsentFilter,
              select: { id: true },
              take: 1,
            },
          }
        : {}),
    },
  });
  const alias = await db.feedAlias.findUnique({
    where: { postId_userId: { postId: channel.postId, userId } },
    select: { alias: true },
  });
  const hasChatConsent = chatConsentFilter
    ? "consentRecords" in sender &&
      Array.isArray(sender.consentRecords) &&
      sender.consentRecords.length > 0
    : true;
  return {
    channel,
    isBlocked: block !== null,
    isPostVisible: post?.status === "VISIBLE",
    sender: {
      accountStatus: sender.accountStatus,
      anonRestrictedUntil: sender.anonRestrictedUntil,
      hasChatConsent,
    },
    senderAlias: alias?.alias ?? FALLBACK_ALIAS,
  };
}

/**
 * Chặn bí danh (API-70, QT6): đóng mọi kênh chưa đóng và hủy mọi yêu cầu đang chờ giữa hai người
 * (kể cả kênh EXPIRED đang trong cửa sổ chọn lộ diện 24 giờ), ở cả hai vai chủ bài/người bình luận.
 * Gọi trong cùng giao dịch tạo alias_blocks; trả các dòng đã đóng để nơi gọi phát WS-16 sau khi commit.
 */
export async function closeFeedConnectionsForBlock(
  tx: Prisma.TransactionClient,
  blockerId: string,
  blockedUserId: string,
): Promise<FeedChannelRow[]> {
  const where = {
    status: { in: ["REQUESTED", "OPEN", "EXPIRED", "REVEALED"] },
    OR: [
      { posterId: blockerId, commenterId: blockedUserId },
      { posterId: blockedUserId, commenterId: blockerId },
    ],
  };
  const rows = await tx.feedConnection.findMany({ where, orderBy: { createdAt: "asc" } });
  if (rows.length === 0) return [];
  await tx.feedConnection.updateMany({
    where: { id: { in: rows.map((r) => r.id) } },
    data: { status: "CLOSED", closedById: blockerId },
  });
  return rows.map((r) => ({ ...r, status: "CLOSED" }));
}

function toFacts(access: FeedChannelAccess | null) {
  return access === null
    ? null
    : {
        ...access.channel,
        isBlocked: access.isBlocked,
        isPostVisible: access.isPostVisible,
        sender: access.sender,
        senderAlias: access.senderAlias,
      };
}

/** Kho lưu tin kênh FEED: đọc ngoài khóa và giao dịch ngắn khóa dòng kênh để ghi nguyên tử (ADR-30). */
export function createPrismaFeedChannelStore(
  prisma: PrismaClient,
  chatConsentFilter?: ActiveConsentQuery,
) {
  return {
    findAccess: async (channelId: string, userId: string) =>
      toFacts(await findFeedChannelAccess(prisma, channelId, userId, chatConsentFilter)),

    findMessage: (channelId: string, userId: string, id: string) =>
      prisma.feedConnectionMessage.findFirst({
        where: { id, connectionId: channelId, senderId: userId },
        select: { id: true, body: true, createdAt: true },
      }),

    transaction<T>(
      channelId: string,
      userId: string,
      run: (tx: {
        readonly facts: ReturnType<typeof toFacts>;
        findMessage(id: string): Promise<{ id: string; body: string; createdAt: Date } | null>;
        createMessage(data: {
          readonly id: string;
          readonly body: string;
          readonly createdAt: Date;
          readonly purgeAfter: Date;
        }): Promise<{
          readonly message: { id: string; body: string; createdAt: Date };
          readonly isNew: boolean;
        }>;
      }) => Promise<T>,
    ): Promise<T> {
      return prisma.$transaction(async (db) => {
        await db.$queryRaw`SELECT id FROM feed_connections WHERE id = ${channelId}::uuid FOR UPDATE`;
        const access = await findFeedChannelAccess(db, channelId, userId, chatConsentFilter);
        return run({
          facts: toFacts(access),
          findMessage: (id) =>
            db.feedConnectionMessage.findFirst({
              where: { id, connectionId: channelId, senderId: userId },
              select: { id: true, body: true, createdAt: true },
            }),
          createMessage: async (data) => {
            const { count } = await db.feedConnectionMessage.createMany({
              data: [{ connectionId: channelId, senderId: userId, ...data }],
              skipDuplicates: true,
            });
            if (count === 1) {
              return {
                message: { id: data.id, body: data.body, createdAt: data.createdAt },
                isNew: true,
              };
            }
            const existing = await db.feedConnectionMessage.findUniqueOrThrow({
              where: { id: data.id },
              select: { id: true, body: true, createdAt: true },
            });
            return { message: existing, isNew: false };
          },
        });
      });
    },
  };
}
