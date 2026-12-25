// Ẩn danh hóa tài khoản theo yêu cầu xóa (U04, QT12, T-046). KHÔNG hoàn tác được. Giữ ID và mọi khóa ngoại để
// đội, điểm, kết quả và nhật ký còn nguyên; chỉ thay danh tính và nội dung do người đó viết.
import { Prisma, type PrismaClient } from "./generated/prisma/client";

type Tx = Prisma.TransactionClient;

/** Trách nhiệm còn dở khiến yêu cầu xóa bị từ chối; câu báo cho người dùng nằm ở `@ud-nexus/core`. */
export type AccountDeletionBlocker = "TEAM_LEADER" | "RESEARCH_LEAD";

const ANONYMIZED_FULL_NAME = "Người dùng đã xóa";
export const REDACTED_CONTENT = "[Nội dung đã xóa theo yêu cầu]";

const OPEN_REQUEST = ["PENDING", "PROCESSING"];
const FINISHED_COMPETITION = ["RESULTS_PUBLISHED", "ARCHIVED"];
const TRANSACTION_TIMEOUT_MS = 60_000;
const TOPIC_ADVISOR_LEFT = "Giảng viên không còn dùng hệ thống.";
const EXPORT_CANCELLED = "Tài khoản đã được xóa theo yêu cầu.";

/**
 * Nội dung có thể bị báo cáo, theo `moderation_reports.target_type`. Tên bảng và điều kiện tác giả là hằng
 * số, không nhận dữ liệu ngoài.
 */
const byAuthor = (column: string) => Prisma.raw(`content.${column}`);
const byParticipant = Prisma.raw(
  "(SELECT p.user_id FROM drop_participants AS p WHERE p.id = content.participant_id)",
);
const REPORTABLE_CONTENT: readonly {
  readonly targetType: string;
  readonly table: Prisma.Sql;
  readonly author: Prisma.Sql;
}[] = [
  { targetType: "FEED_POST", table: Prisma.raw("feed_posts"), author: byAuthor("author_id") },
  { targetType: "FEED_COMMENT", table: Prisma.raw("feed_comments"), author: byAuthor("author_id") },
  { targetType: "DROP_MESSAGE", table: Prisma.raw("drop_messages"), author: byParticipant },
  {
    targetType: "SAVED_CONNECTION_MESSAGE",
    table: Prisma.raw("saved_connection_messages"),
    author: byParticipant,
  },
  {
    targetType: "FEED_CONNECTION_MESSAGE",
    table: Prisma.raw("feed_connection_messages"),
    author: byAuthor("sender_id"),
  },
];

/** Nội dung đang là bằng chứng: còn ít nhất một báo cáo chưa kết luận. */
const hasOpenReport = (targetType: string) => Prisma.sql`EXISTS (
  SELECT 1 FROM moderation_reports AS report
  WHERE report.target_type = ${targetType}
    AND report.target_id = content.id
    AND report.status IN ('OPEN', 'AUTO_HIDDEN')
)`;

/**
 * Trách nhiệm phải bàn giao trước khi xóa. Đội của cuộc thi đã công bố kết quả không tính, vì khi đó không
 * còn đổi Trưởng nhóm được. Đề tài còn DRAFT cũng không tính: hệ thống chưa có thao tác bỏ bản nháp.
 */
export async function findAccountDeletionBlocker(
  db: PrismaClient | Tx,
  userId: string,
): Promise<AccountDeletionBlocker | null> {
  const team = await db.teamMember.findFirst({
    where: {
      userId,
      role: "LEADER",
      leftAt: null,
      team: {
        status: { not: "WITHDRAWN" },
        competition: { status: { notIn: FINISHED_COMPETITION } },
        members: { some: { userId: { not: userId }, leftAt: null, user: { anonymizedAt: null } } },
      },
    },
    select: { id: true },
  });
  if (team !== null) return "TEAM_LEADER";
  const project = await db.researchProject.findFirst({
    where: { leadId: userId, status: { notIn: ["DRAFT", "CLOSED"] } },
    select: { id: true },
  });
  return project === null ? null : "RESEARCH_LEAD";
}

/**
 * Thay chữ của bài, bình luận và tin nhắn, trừ nội dung còn báo cáo chưa kết luận. Khóa dòng rồi mới thay
 * bằng câu lệnh riêng, giống retention.ts: việc tạo báo cáo cũng khóa dòng nội dung, nên câu lệnh thứ hai
 * thấy được báo cáo vừa commit.
 */
async function redactReportableContent(tx: Tx, userId: string): Promise<number> {
  let redacted = 0;
  for (const { targetType, table, author } of REPORTABLE_CONTENT) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT content.id::text AS id FROM ${table} AS content
      WHERE ${author} = ${userId}::uuid AND content.body <> ${REDACTED_CONTENT}
      ORDER BY content.id
      FOR UPDATE OF content
    `;
    if (rows.length === 0) continue;
    redacted += await tx.$executeRaw`
      UPDATE ${table} AS content SET body = ${REDACTED_CONTENT}
      WHERE content.id = ANY(${rows.map((row) => row.id)}::uuid[]) AND NOT ${hasOpenReport(targetType)}
    `;
  }
  return redacted;
}

/** Tin của người này đã ghim lên Thẻ tổng kết của cả phòng, nhận ra qua bí danh trong phòng. */
async function redactPinnedPoints(tx: Tx, userId: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE takeaway_cards AS card
    SET pinned_points = (
      SELECT jsonb_agg(
        CASE WHEN point->>'alias' = author.alias
          THEN jsonb_set(point, '{body}', to_jsonb(${REDACTED_CONTENT}::text))
          ELSE point
        END ORDER BY position)
      FROM jsonb_array_elements(card.pinned_points) WITH ORDINALITY AS item(point, position)
    )
    FROM drop_participants AS author
    WHERE author.user_id = ${userId}::uuid AND card.room_id = author.room_id
      AND card.pinned_points @> jsonb_build_array(jsonb_build_object('alias', author.alias))
  `;
}

async function redactOwnedContent(tx: Tx, userId: string): Promise<void> {
  await redactReportableContent(tx, userId);
  await redactPinnedPoints(tx, userId);
  await tx.takeawayCard.updateMany({
    where: { userId },
    data: { ownStatement: REDACTED_CONTENT, isPublic: false },
  });
  // Nhận định đăng ký thay mặt đội là nội dung của đội, giữ như bài nộp.
  await tx.dropRegistration.updateMany({
    where: { userId, kind: "INDIVIDUAL" },
    data: { statement: REDACTED_CONTENT },
  });
  await tx.pblProject.updateMany({
    where: { userId },
    data: {
      title: REDACTED_CONTENT,
      courseName: null,
      year: null,
      semester: null,
      summary: null,
      linkUrl: null,
      isPublic: false,
    },
  });
}

/** Rút đơn vào đội đang chờ và xóa lời nhắn của mọi đơn đã gửi (T-424). */
async function clearTeamApplications(tx: Tx, userId: string, now: Date): Promise<void> {
  await tx.teamApplication.updateMany({
    where: { applicantId: userId, status: "PENDING" },
    data: { status: "WITHDRAWN", decidedAt: now },
  });
  await tx.teamApplication.updateMany({ where: { applicantId: userId }, data: { message: null } });
}

/** Rút đơn đề tài gợi ý đang chờ, xóa lời nhắn, và đóng các đề tài gợi ý người này còn mở (ADR-58). */
async function clearResearchTopics(tx: Tx, userId: string, now: Date): Promise<void> {
  // Khóa đề tài trước đơn, cùng thứ tự với Web, để không có đơn mới chen vào lúc đóng.
  await tx.$queryRaw`
    SELECT id FROM research_topics
    WHERE (advisor_id = ${userId}::uuid AND status = 'OPEN')
       OR id IN (SELECT topic_id FROM research_topic_applications
                 WHERE applicant_id = ${userId}::uuid AND status = 'PENDING')
    ORDER BY id FOR UPDATE`;
  await tx.researchTopicApplication.updateMany({
    where: { applicantId: userId, status: "PENDING" },
    data: { status: "WITHDRAWN", decidedAt: now },
  });
  await tx.researchTopicApplication.updateMany({
    where: { applicantId: userId },
    data: { message: null },
  });
  await tx.researchTopicApplication.updateMany({
    where: { topic: { advisorId: userId }, status: "PENDING" },
    data: {
      status: "DECLINED",
      decidedAt: now,
      decisionReason: TOPIC_ADVISOR_LEFT,
    },
  });
  await tx.researchTopic.updateMany({
    where: { advisorId: userId, status: "OPEN" },
    data: { status: "CLOSED", updatedAt: now },
  });
}

async function anonymizeIdentity(tx: Tx, userId: string, now: Date): Promise<void> {
  const email = `deleted+${userId}@anonymized.local`;
  await tx.user.update({
    where: { id: userId },
    data: {
      email,
      schoolEmail: null,
      fullName: ANONYMIZED_FULL_NAME,
      providerSubject: `deleted:${userId}`,
      studentCode: null,
      bio: null,
      isReadyForTeam: false,
      thinkingAxesPublic: false,
      anonymizedAt: now,
    },
  });
  await tx.authSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now, revokedReason: "LOGOUT" },
  });
  await tx.authSession.updateMany({
    where: { userId },
    data: { ipAddress: null, userAgent: null },
  });
  await tx.invitation.updateMany({ where: { acceptedById: userId }, data: { email } });
  await tx.notification.deleteMany({ where: { userId } });
  await tx.notificationPreference.deleteMany({ where: { userId } });
  // Dòng users được giữ lại nên ON DELETE CASCADE không chạy: phải xóa thiết bị nhận Web Push ở đây (T-085).
  await tx.pushSubscription.deleteMany({ where: { userId } });
  // Tệp xuất chứa toàn bộ dữ liệu vừa ẩn danh: cho hết hạn ngay để job dọn tệp xóa ở lượt kế tiếp.
  await tx.dataRequest.updateMany({
    where: { userId, kind: "EXPORT", status: "DONE", exportExpiresAt: { gt: now } },
    data: { exportExpiresAt: now },
  });
  await tx.dataRequest.updateMany({
    where: { userId, kind: "EXPORT", status: { in: OPEN_REQUEST } },
    data: { status: "REJECTED", rejectReason: EXPORT_CANCELLED, processedAt: now },
  });
}

export type AccountDeletionResult =
  | { readonly outcome: "DONE" | "SKIPPED" }
  | { readonly outcome: "BLOCKED"; readonly blocker: AccountDeletionBlocker };

/**
 * Xử lý một yêu cầu xóa trong một transaction: hoặc xong toàn bộ, hoặc không đổi gì. Chạy lại an toàn vì yêu
 * cầu đã đóng thì bỏ qua. Điều kiện từ chối được kiểm lại ở đây, sau khi khóa tài khoản, vì người gửi có thể
 * nhận quyền Trưởng nhóm sau lúc gửi yêu cầu.
 */
export async function processAccountDeletion(
  db: PrismaClient,
  requestId: string,
  now: Date,
  describeBlocker: (blocker: AccountDeletionBlocker) => string,
): Promise<AccountDeletionResult> {
  return db.$transaction(
    async (tx): Promise<AccountDeletionResult> => {
      const open = { id: requestId, kind: "DELETE", status: { in: OPEN_REQUEST } };
      const request = await tx.dataRequest.findFirst({ where: open, select: { userId: true } });
      if (request === null) return { outcome: "SKIPPED" };
      const { userId } = request;
      // Cùng khóa với `lockUserIdentityForUpdate` của Web (đổi Trưởng nhóm, vào đội, khóa tài khoản).
      await tx.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${`ud_nexus:user:${userId}`}, 0))
      `;
      const blocker = await findAccountDeletionBlocker(tx, userId);
      const { count } = await tx.dataRequest.updateMany({
        where: open,
        data:
          blocker === null
            ? { status: "DONE", processedAt: now }
            : { status: "REJECTED", processedAt: now, rejectReason: describeBlocker(blocker) },
      });
      if (count === 0) return { outcome: "SKIPPED" };
      if (blocker !== null) return { outcome: "BLOCKED", blocker };
      await anonymizeIdentity(tx, userId, now);
      await redactOwnedContent(tx, userId);
      await clearTeamApplications(tx, userId, now);
      await clearResearchTopics(tx, userId, now);
      return { outcome: "DONE" };
    },
    { timeout: TRANSACTION_TIMEOUT_MS },
  );
}

/**
 * Thay nốt nội dung của tài khoản đã ẩn danh từng được giữ làm bằng chứng, sau khi mọi báo cáo đã kết luận.
 * Trả số dòng đã thay.
 */
export async function redactReleasedContent(db: PrismaClient, userLimit: number): Promise<number> {
  const leftovers = Prisma.join(
    REPORTABLE_CONTENT.map(
      ({ targetType, table, author }) => Prisma.sql`
        SELECT account.id FROM ${table} AS content
        JOIN users AS account ON account.id = ${author}
        WHERE account.anonymized_at IS NOT NULL AND content.body <> ${REDACTED_CONTENT}
          AND NOT ${hasOpenReport(targetType)}`,
    ),
    " UNION ",
  );
  const users = await db.$queryRaw<{ id: string }[]>`
    SELECT id::text AS id FROM (${leftovers}) AS leftover ORDER BY id LIMIT ${userLimit}
  `;
  let redacted = 0;
  for (const { id } of users) {
    redacted += await db.$transaction((tx) => redactReportableContent(tx, id), {
      timeout: TRANSACTION_TIMEOUT_MS,
    });
  }
  return redacted;
}
