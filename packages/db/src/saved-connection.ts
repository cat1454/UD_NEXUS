// Kênh kết nối ẩn danh 7 ngày và Thẻ tổng kết (N04, QT5, QT11, T-100): truy vấn dùng chung cho Web
// (API-11, API-53 → API-55), Realtime (adapter /connections) và Worker (đóng kênh hết hạn). Hai bên của
// kênh là hai người quyết định (is_decider) của phòng nguồn; không ai khác đọc được kênh, tin hay thẻ.
// Chỉ trả dữ liệu: quyết định cho phép và trạng thái hiệu lực nằm ở @ud-nexus/core.
import type { Prisma, PrismaClient } from "./generated/prisma/client";

export interface SavedConnectionAccessRow {
  readonly connectionId: string;
  readonly status: string;
  readonly expiresAt: Date;
  readonly participantId: string;
  readonly alias: string;
  readonly peerAlias: string;
  /** Chỉ để phát WS-17 vào phòng riêng của bên kia (T-367); không bao giờ trả cho client. */
  readonly peerUserId: string;
}

const PARTY = { isDecider: true } as const;

/** Kênh nhìn từ `userId`; `null` khi người này không phải một trong hai bên (hoặc kênh không tồn tại). */
export async function findSavedConnectionAccess(
  db: PrismaClient,
  connectionId: string,
  userId: string,
): Promise<SavedConnectionAccessRow | null> {
  const connection = await db.savedConnection.findFirst({
    where: { id: connectionId, room: { participants: { some: { userId, ...PARTY } } } },
    select: {
      id: true,
      status: true,
      expiresAt: true,
      room: {
        select: {
          participants: { where: PARTY, select: { id: true, userId: true, alias: true } },
        },
      },
    },
  });
  if (connection === null) return null;
  const me = connection.room.participants.find((p) => p.userId === userId);
  const peer = connection.room.participants.find((p) => p.userId !== userId);
  if (me === undefined || peer === undefined) return null;
  return {
    connectionId: connection.id,
    status: connection.status,
    expiresAt: connection.expiresAt,
    participantId: me.id,
    alias: me.alias,
    peerAlias: peer.alias,
    peerUserId: peer.userId,
  };
}

export const MAX_SAVED_CONNECTIONS_LIST = 100;

export interface ListSavedConnectionsOptions {
  readonly status?: "OPEN" | "EXPIRED" | "CLOSED";
  readonly now?: Date;
  readonly limit?: number;
}

/** Các kênh của `userId`, mới nhất trước (tối đa 100). Lọc trạng thái hiệu lực ngay trong SQL. */
export async function listSavedConnections(
  db: PrismaClient,
  userId: string,
  options: ListSavedConnectionsOptions = {},
) {
  const now = options.now ?? new Date();
  const statusFilter: Prisma.SavedConnectionWhereInput =
    options.status === "OPEN"
      ? { status: "OPEN", expiresAt: { gt: now } }
      : options.status === "EXPIRED"
        ? { OR: [{ status: "EXPIRED" }, { status: "OPEN", expiresAt: { lte: now } }] }
        : options.status === "CLOSED"
          ? { status: "CLOSED" }
          : {};
  const rows = await db.savedConnection.findMany({
    where: {
      room: { participants: { some: { userId, ...PARTY } } },
      ...statusFilter,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: options.limit ?? MAX_SAVED_CONNECTIONS_LIST,
    select: {
      id: true,
      status: true,
      expiresAt: true,
      room: { select: { participants: { where: PARTY, select: { userId: true, alias: true } } } },
    },
  });
  return rows.flatMap((row) => {
    const peer = row.room.participants.find((p) => p.userId !== userId);
    return peer === undefined
      ? []
      : [
          {
            savedConnectionId: row.id,
            peerAlias: peer.alias,
            status: row.status,
            expiresAt: row.expiresAt,
          },
        ];
  });
}

/**
 * Tin của kênh, mới nhất trước, phân trang con trỏ theo id (UUIDv7 tăng theo thời gian). Bỏ tin đang
 * tạm ẩn vì bị báo cáo (QT11). Gọi sau khi đã kiểm người gọi là một bên của kênh.
 */
export async function listSavedMessages(
  db: PrismaClient,
  connectionId: string,
  page: { readonly before?: string; readonly size: number },
) {
  const rows = await db.savedConnectionMessage.findMany({
    where: {
      connectionId,
      isHidden: false,
      ...(page.before === undefined ? {} : { id: { lt: page.before } }),
    },
    orderBy: { id: "desc" },
    take: page.size + 1,
    select: {
      id: true,
      body: true,
      createdAt: true,
      participantId: true,
      participant: { select: { alias: true } },
    },
  });
  const hasMore = rows.length > page.size;
  const items = rows.slice(0, page.size).map(({ participant, ...row }) => ({
    ...row,
    alias: participant.alias,
  }));
  return { items, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null };
}

export interface NewSavedMessageRow {
  readonly id: string;
  readonly connectionId: string;
  readonly participantId: string;
  readonly body: string;
  readonly createdAt: Date;
  readonly purgeAfter: Date;
}

/** Khoá cùng dòng với thao tác đóng kênh. Trả null khi kênh đã đóng và false khi tin trùng. */
export async function createSavedMessage(
  db: PrismaClient,
  message: NewSavedMessageRow,
): Promise<boolean | null> {
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM saved_connections
      WHERE id = ${message.connectionId}::uuid AND status = 'OPEN' AND expires_at > ${message.createdAt}
      FOR UPDATE
    `;
    if (rows.length === 0) return null;
    const { count } = await tx.savedConnectionMessage.createMany({
      data: [message],
      skipDuplicates: true,
    });
    return count === 1;
  });
}

export async function hasSavedMessage(db: PrismaClient, messageId: string): Promise<boolean> {
  const found = await db.savedConnectionMessage.findUnique({
    where: { id: messageId },
    select: { id: true },
  });
  return found !== null;
}

/**
 * Một trong hai bên đóng kênh (API-55): ghi CLOSED một lần, gọi lại không đổi `closed_at`. `null` khi
 * không phải một bên của kênh. Kênh đã hết hạn vẫn đóng được (chấm dứt chủ động).
 */
export async function closeSavedConnection(
  db: PrismaClient,
  connectionId: string,
  userId: string,
  now: Date,
): Promise<{ readonly isChanged: boolean; readonly expiresAt: Date } | null> {
  const access = await findSavedConnectionAccess(db, connectionId, userId);
  if (access === null) return null;
  const { count } = await db.savedConnection.updateMany({
    where: { id: connectionId, status: { not: "CLOSED" } },
    data: { status: "CLOSED", closedAt: now },
  });
  return { isChanged: count > 0, expiresAt: access.expiresAt };
}

/**
 * Chặn bí danh (U11, T-101) tính như đóng kênh (quyết định của TV1 ngày 16/12/2026): đóng mọi kênh chưa
 * CLOSED mà hai người là hai bên, theo cả hai chiều. Không ai gửi được nữa; cả hai vẫn đọc lịch sử và báo
 * cáo tin cũ tới khi tin bị dọn sau 90 ngày (QT12). Gọi lại không đổi `closed_at`. Trả các kênh vừa đóng
 * để nơi gọi phát WS-16, giống API-55.
 */
export async function closeSavedConnectionsBetween(
  db: Pick<PrismaClient, "savedConnection">,
  userId: string,
  otherUserId: string,
  now: Date,
): Promise<{ readonly id: string; readonly expiresAt: Date }[]> {
  if (userId === otherUserId) return [];
  const bothParties = [userId, otherUserId].map((id) => ({
    room: { participants: { some: { userId: id, ...PARTY } } },
  }));
  return db.savedConnection.updateManyAndReturn({
    where: { status: { not: "CLOSED" }, AND: bothParties },
    data: { status: "CLOSED", closedAt: now },
    select: { id: true, expiresAt: true },
  });
}

/**
 * Worker: chuyển các kênh OPEN đã qua `expires_at` sang EXPIRED. Có điều kiện trạng thái nên chạy lặp
 * hoặc chạy song song chỉ chuyển mỗi kênh một lần; trả các kênh vừa chuyển để phát WS-16.
 */
export async function expireSavedConnections(db: PrismaClient, now: Date, limit: number) {
  const due = await db.savedConnection.findMany({
    where: { status: "OPEN", expiresAt: { lte: now } },
    orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
    take: limit,
    select: { id: true },
  });
  if (due.length === 0) return [];
  return db.savedConnection.updateManyAndReturn({
    where: { id: { in: due.map((row) => row.id) }, status: "OPEN", expiresAt: { lte: now } },
    data: { status: "EXPIRED" },
    select: { id: true, expiresAt: true },
  });
}

/** Kho Thẻ tổng kết của chính `userId` (API-11); thẻ của người khác không bao giờ có trong kết quả. */
export async function listTakeawayCards(
  db: PrismaClient,
  userId: string,
  page: { readonly skip: number; readonly take: number },
) {
  const [total, rows] = await Promise.all([
    db.takeawayCard.count({ where: { userId } }),
    db.takeawayCard.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: page.skip,
      take: page.take,
      select: {
        id: true,
        roomId: true,
        prompt: true,
        ownStatement: true,
        pinnedPoints: true,
        isPublic: true,
        createdAt: true,
      },
    }),
  ]);
  return { total, rows };
}
