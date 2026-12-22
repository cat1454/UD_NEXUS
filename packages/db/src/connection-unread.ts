// Số tin chưa đọc, tin cuối và mốc đã đọc của kênh trao đổi (N04, N06, T-367): truy vấn dùng chung cho
// API-62 (kênh 72 giờ Bảng tin), API-53 (kênh 7 ngày sau Phiên ghép đội) và hai API đánh dấu đã đọc.
// Tin chưa đọc: tin của bên kia, chưa bị ẩn, có (created_at, id) lớn hơn mốc của người xem. Một truy vấn
// cho cả danh sách, không N+1. Quyền xem kênh do nơi gọi kiểm trước.
import { Prisma, type PrismaClient } from "./generated/prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

export type ConnectionKind = "FEED" | "SAVED";

export interface ChannelUnreadSummary {
  readonly unreadCount: number;
  /** Tin cuối chưa ẩn; `null` khi kênh chưa có tin. */
  readonly lastMessage: {
    readonly text: string;
    readonly createdAt: Date;
    readonly isMine: boolean;
  } | null;
}

/** Tên bảng và cách biết "tin của tôi" theo loại kênh; chỉ là hằng số, không nhận dữ liệu người dùng. */
const TABLES = {
  FEED: {
    messages: Prisma.raw("feed_connection_messages"),
    reads: Prisma.raw("feed_connection_reads"),
    senderJoin: Prisma.empty,
    senderUser: Prisma.raw("m.sender_id"),
  },
  SAVED: {
    messages: Prisma.raw("saved_connection_messages"),
    reads: Prisma.raw("saved_connection_reads"),
    senderJoin: Prisma.raw("JOIN drop_participants p ON p.id = m.participant_id"),
    senderUser: Prisma.raw("p.user_id"),
  },
} as const;

interface SummaryRow {
  connectionId: string;
  unreadCount: number;
  lastText: string | null;
  lastCreatedAt: Date | null;
  lastIsMine: boolean | null;
}

export async function summarizeChannelUnread(
  db: Db,
  kind: ConnectionKind,
  userId: string,
  connectionIds: readonly string[],
): Promise<Map<string, ChannelUnreadSummary>> {
  if (connectionIds.length === 0) return new Map();
  const t = TABLES[kind];
  const rows = await db.$queryRaw<SummaryRow[]>`
    SELECT ids.id::text AS "connectionId",
      (SELECT count(*)::int FROM ${t.messages} m ${t.senderJoin}
        LEFT JOIN ${t.reads} r ON r.connection_id = m.connection_id AND r.user_id = ${userId}::uuid
        WHERE m.connection_id = ids.id AND NOT m.is_hidden AND ${t.senderUser} <> ${userId}::uuid
          AND (r.connection_id IS NULL OR (m.created_at, m.id) > (r.last_read_at, r.last_read_message_id))
      ) AS "unreadCount",
      last.body AS "lastText", last.created_at AS "lastCreatedAt", last.is_mine AS "lastIsMine"
    FROM unnest(${[...connectionIds]}::uuid[]) AS ids(id)
    LEFT JOIN LATERAL (
      SELECT m.body, m.created_at, ${t.senderUser} = ${userId}::uuid AS is_mine
      FROM ${t.messages} m ${t.senderJoin}
      WHERE m.connection_id = ids.id AND NOT m.is_hidden
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT 1
    ) last ON true`;
  return new Map(
    rows.map((row) => [
      row.connectionId,
      {
        unreadCount: row.unreadCount,
        lastMessage:
          row.lastText === null || row.lastCreatedAt === null
            ? null
            : { text: row.lastText, createdAt: row.lastCreatedAt, isMine: row.lastIsMine === true },
      },
    ]),
  );
}

export type MarkChannelReadResult = "ADVANCED" | "UNCHANGED" | "MESSAGE_NOT_FOUND";

/**
 * Dời mốc đã đọc của `userId` tới `messageId` (hoặc tin mới nhất khi không truyền). Mốc chỉ tiến: đọc
 * lại tin cũ ở tab khác không làm tin mới hơn thành chưa đọc. Trả MESSAGE_NOT_FOUND khi tin không thuộc kênh.
 */
export async function markChannelRead(
  db: Db,
  kind: ConnectionKind,
  input: { readonly connectionId: string; readonly userId: string; readonly messageId?: string },
): Promise<MarkChannelReadResult> {
  const t = TABLES[kind];
  const target = input.messageId ? Prisma.sql`m.id = ${input.messageId}::uuid` : Prisma.sql`TRUE`;
  const found = await db.$queryRaw<{ id: string; createdAt: Date }[]>`
    SELECT m.id::text AS id, m.created_at AS "createdAt" FROM ${t.messages} m
    WHERE m.connection_id = ${input.connectionId}::uuid AND ${target}
    ORDER BY m.created_at DESC, m.id DESC LIMIT 1`;
  const message = found[0];
  if (message === undefined) return input.messageId ? "MESSAGE_NOT_FOUND" : "UNCHANGED";
  const changed = await db.$executeRaw`
    INSERT INTO ${t.reads} AS r (connection_id, user_id, last_read_at, last_read_message_id, updated_at)
    VALUES (${input.connectionId}::uuid, ${input.userId}::uuid, ${message.createdAt}, ${message.id}::uuid, now())
    ON CONFLICT (connection_id, user_id) DO UPDATE
      SET last_read_at = EXCLUDED.last_read_at,
          last_read_message_id = EXCLUDED.last_read_message_id,
          updated_at = now()
      WHERE (EXCLUDED.last_read_at, EXCLUDED.last_read_message_id) > (r.last_read_at, r.last_read_message_id)`;
  return changed > 0 ? "ADVANCED" : "UNCHANGED";
}
