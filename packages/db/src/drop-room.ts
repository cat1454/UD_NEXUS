// Truy vấn đọc phòng thảo luận, dùng chung cho Web (API-50) và Realtime (WS-01 → WS-05, T-070).
// Lệch điều kiện giữa hai nơi là lỗi lộ dữ liệu, nên viết một lần ở đây. Chỉ trả dữ liệu; quyết định
// cho phép hay từ chối và việc chọn trường trả ra nằm ở @ud-nexus/core.
import { Prisma, type PrismaClient } from "./generated/prisma/client";

/**
 * Tư cách còn hiệu lực của `userId` trong phòng, cho truy vấn có `drop_participants p` JOIN
 * `drop_sessions s`. Người đã rời phòng (left_at) không còn là thành viên. Phòng thử được ghi trước để có
 * thể mở đúng giờ sau khi ghép, nên phiên còn MATCHING chưa tính.
 */
function activeMembership(roomId: string, userId: string): Prisma.Sql {
  return Prisma.sql`p.room_id = ${roomId}::uuid AND p.user_id = ${userId}::uuid
    AND p.left_at IS NULL AND s.status <> 'MATCHING'`;
}

/** Truy vấn tách quan hệ tốn một lượt CSDL mỗi quan hệ; Realtime gọi các hàm này ở đường nóng (T-124). */
const MEMBERSHIP_FROM = Prisma.sql`drop_participants p
    JOIN drop_rooms r ON r.id = p.room_id AND r.session_id = p.session_id
    JOIN drop_sessions s ON s.id = p.session_id`;

interface MembershipRow {
  readonly participantId: string;
  readonly disconnectedAt: Date | null;
  readonly hasJoined: boolean;
  readonly alias: string;
  readonly status: string;
  readonly discussionEndsAt: Date;
  readonly choiceEndsAt: Date;
  readonly closedAt: Date | null;
}

/**
 * Tư cách của `userId` trong phòng và mốc giờ phòng; `null` khi không phải thành viên. `hasJoined` cho
 * biết đã từng vào phòng qua Socket.IO: Worker khởi tạo `joined_at = matched_at`, lần vào đầu ghi mốc
 * muộn hơn (T-098). Cùng điều kiện
 * {@link activeMembership}, một truy vấn JOIN thay vì hai (Prisma tách quan hệ `room`): Realtime
 * gọi hàm này ở mỗi tin nhắn và mỗi lượt đồng bộ giờ (T-124).
 */
export async function findDropRoomMembership(db: PrismaClient, roomId: string, userId: string) {
  const rows = await db.$queryRaw<MembershipRow[]>`
    SELECT p.id AS "participantId", p.disconnected_at AS "disconnectedAt",
           COALESCE(p.joined_at > s.matched_at, false) AS "hasJoined", p.alias,
           r.status, r.discussion_ends_at AS "discussionEndsAt",
           r.choice_ends_at AS "choiceEndsAt", r.closed_at AS "closedAt"
    FROM ${MEMBERSHIP_FROM}
    WHERE ${activeMembership(roomId, userId)}
    LIMIT 1`;
  const row = rows[0];
  if (row === undefined) return null;
  const { participantId, disconnectedAt, hasJoined, alias, ...room } = row;
  return { participantId, disconnectedAt, hasJoined, alias, room };
}

interface SnapshotRow {
  readonly viewerId: string;
  readonly disconnectedAt: Date | null;
  readonly hasJoined: boolean;
  readonly id: string;
  readonly kind: string;
  readonly status: string;
  readonly discussionEndsAt: Date;
  readonly choiceEndsAt: Date;
  readonly closedAt: Date | null;
  readonly members: readonly {
    readonly id: string;
    readonly alias: string;
    readonly side: string;
    readonly isDecider: boolean;
    readonly statement: string | null;
    readonly filterReasons: readonly string[] | null;
  }[];
  readonly pinnedMessageIds: readonly string[];
}

/**
 * Phòng cùng mọi người trong phòng, nhìn từ `userId`; `null` khi không phải thành viên. Không đọc
 * user_id, họ tên, email hay trường của ai. Một truy vấn thay vì năm (Prisma tách từng quan hệ): Realtime
 * đọc lại snapshot mỗi lần có người vào, rời phòng (T-124). Người trong phòng theo thứ tự vào phòng.
 * `membership` là mốc của người xem, cùng nghĩa với {@link findDropRoomMembership}, để lượt vào phòng
 * không phải tra riêng.
 */
export async function findDropRoomSnapshot(db: PrismaClient, roomId: string, userId: string) {
  const rows = await db.$queryRaw<SnapshotRow[]>`
    SELECT p.id AS "viewerId", p.disconnected_at AS "disconnectedAt",
           COALESCE(p.joined_at > s.matched_at, false) AS "hasJoined", r.id, r.kind, r.status,
           r.discussion_ends_at AS "discussionEndsAt", r.choice_ends_at AS "choiceEndsAt",
           r.closed_at AS "closedAt",
           COALESCE((
             SELECT json_agg(json_build_object(
                      'id', m.id, 'alias', m.alias, 'side', m.side, 'isDecider', m.is_decider,
                      'statement', g.statement, 'filterReasons', g.reject_reason)
                    ORDER BY m.joined_at, m.id)
             FROM drop_participants m
             LEFT JOIN drop_registrations g ON g.id = m.registration_id
             WHERE m.room_id = r.id AND m.session_id = r.session_id
           ), '[]'::json) AS members,
           COALESCE((
             SELECT json_agg(x.id ORDER BY x.created_at, x.id)
             FROM drop_messages x
             WHERE x.room_id = r.id AND x.is_pinned AND NOT x.is_hidden
           ), '[]'::json) AS "pinnedMessageIds"
    FROM ${MEMBERSHIP_FROM}
    WHERE ${activeMembership(roomId, userId)}
    LIMIT 1`;
  const row = rows[0];
  if (row === undefined) return null;
  const { viewerId, disconnectedAt, hasJoined, members, pinnedMessageIds, ...room } = row;
  return {
    viewerId,
    membership: { disconnectedAt, hasJoined },
    snapshot: {
      ...room,
      members: members.map((member) => ({
        ...member,
        filterReasons: member.filterReasons ?? [],
      })),
      pinnedMessageIds,
    },
  };
}

interface MessageRow {
  readonly id: string;
  readonly kind: string;
  readonly body: string;
  readonly createdAt: Date;
  readonly alias: string | null;
}

/** Tin của phòng theo thứ tự gửi, bỏ tin đang tạm ẩn vì bị báo cáo (QT11). Một truy vấn JOIN (T-124). */
export async function listDropRoomMessages(db: PrismaClient, roomId: string) {
  return db.$queryRaw<MessageRow[]>`
    SELECT x.id, x.kind, x.body, x.created_at AS "createdAt", p.alias
    FROM drop_messages x
    LEFT JOIN drop_participants p ON p.id = x.participant_id AND p.room_id = x.room_id
    WHERE x.room_id = ${roomId}::uuid AND NOT x.is_hidden
    ORDER BY x.created_at, x.id`;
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

/** WS-04 ghi đúng một tin. Một câu lệnh nguyên tử tránh giữ kết nối qua BEGIN/COMMIT riêng. */
export async function insertDropUserMessage(
  db: PrismaClient,
  message: NewDropMessage,
): Promise<boolean> {
  const count = await db.$executeRaw`
    INSERT INTO drop_messages (id, room_id, participant_id, kind, body, created_at, purge_after)
    VALUES (${message.id}::uuid, ${message.roomId}::uuid, ${message.participantId}::uuid,
            'USER', ${message.body}, ${message.createdAt}, ${message.purgeAfter})
    ON CONFLICT (id) DO NOTHING`;
  return count === 1;
}
