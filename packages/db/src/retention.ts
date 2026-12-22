// Dọn dữ liệu hết hạn lưu (T-086, QT12, D15): tin nhắn quá `purge_after` ở ba bảng tin nhắn và phiên đăng
// nhập đã hết hạn (ADR-24). Mỗi lô là một transaction ngắn, nên dừng giữa chừng rồi chạy lại vẫn an toàn.
import { Prisma, type PrismaClient } from "./generated/prisma/client";

export type PurgeableMessageKind =
  "DROP_MESSAGE" | "SAVED_CONNECTION_MESSAGE" | "FEED_CONNECTION_MESSAGE";

/** Tên bảng theo loại tin, trùng `moderation_reports.target_type`; chỉ là hằng số, không nhận dữ liệu ngoài. */
const MESSAGE_TABLES: Readonly<Record<PurgeableMessageKind, Prisma.Sql>> = {
  DROP_MESSAGE: Prisma.raw("drop_messages"),
  SAVED_CONNECTION_MESSAGE: Prisma.raw("saved_connection_messages"),
  FEED_CONNECTION_MESSAGE: Prisma.raw("feed_connection_messages"),
};

export const PURGEABLE_MESSAGE_KINDS = Object.keys(
  MESSAGE_TABLES,
) as readonly PurgeableMessageKind[];

/** Tin đang là bằng chứng: còn ít nhất một báo cáo chưa kết luận. */
const hasOpenReport = (kind: PurgeableMessageKind) => Prisma.sql`EXISTS (
  SELECT 1 FROM moderation_reports AS report
  WHERE report.target_type = ${kind}
    AND report.target_id = message.id
    AND report.status IN ('OPEN', 'AUTO_HIDDEN')
)`;

export interface PurgeBatch {
  /** Số dòng đã xét trong lô; nhỏ hơn giới hạn nghĩa là hết việc. */
  readonly examined: number;
  readonly deleted: number;
}

/**
 * Xóa một lô tin đã tới `purge_after` và không có báo cáo đang mở.
 *
 * Khóa dòng tin trước rồi mới xóa bằng câu lệnh riêng: người dùng có thể báo cáo tin đúng lúc này và
 * việc tạo báo cáo cũng khóa dòng tin (moderation-reports.ts). Câu lệnh xóa kiểm báo cáo lại sau khi đã
 * giữ khóa nên thấy báo cáo vừa commit. Tin đang bị khóa nơi khác được bỏ qua, để lần sau.
 */
export async function purgeExpiredMessages(
  db: PrismaClient,
  kind: PurgeableMessageKind,
  now: Date,
  limit: number,
): Promise<PurgeBatch> {
  const table = MESSAGE_TABLES[kind];
  return db.$transaction(async (tx) => {
    const due = await tx.$queryRaw<{ id: string }[]>`
      SELECT message.id::text AS id FROM ${table} AS message
      WHERE message.purge_after <= ${now} AND NOT ${hasOpenReport(kind)}
      ORDER BY message.purge_after, message.id
      LIMIT ${limit}
      FOR UPDATE OF message SKIP LOCKED
    `;
    if (due.length === 0) return { examined: 0, deleted: 0 };
    const deleted = await tx.$executeRaw`
      DELETE FROM ${table} AS message
      WHERE message.id = ANY(${due.map((row) => row.id)}::uuid[]) AND NOT ${hasOpenReport(kind)}
    `;
    return { examined: due.length, deleted };
  });
}

/** Xóa một lô phiên đăng nhập đã hết hạn; phiên hết hạn không gia hạn lại được. */
export async function purgeExpiredAuthSessions(
  db: PrismaClient,
  now: Date,
  limit: number,
): Promise<PurgeBatch> {
  const due = await db.authSession.findMany({
    where: { expiresAt: { lte: now } },
    orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
    take: limit,
    select: { id: true },
  });
  if (due.length === 0) return { examined: 0, deleted: 0 };
  const { count } = await db.authSession.deleteMany({
    where: { id: { in: due.map((row) => row.id) }, expiresAt: { lte: now } },
  });
  return { examined: due.length, deleted: count };
}
