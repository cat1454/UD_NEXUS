// Ghi báo cáo và snapshot nội dung theo cùng transaction (QT11, QT12, T-101).
import type { Prisma, PrismaClient } from "./generated/prisma/client";

export interface CreateDropMessageReportInput {
  readonly reporterId: string;
  readonly targetId: string;
  readonly reasonCode: string;
  readonly detail: string | null;
}

export type CreateDropMessageReportResult =
  | { readonly kind: "NOT_FOUND" }
  | { readonly kind: "DUPLICATE" }
  | { readonly kind: "CREATED"; readonly id: string; readonly status: "OPEN" | "AUTO_HIDDEN" };

/**
 * Chỉ báo cáo được tin nhắn do thành viên gửi, còn hiển thị trong phòng mà người báo cáo đang tham gia.
 * Khóa tin nhắn tuần tự hóa báo cáo đồng thời; unique index là chốt cuối cho báo cáo trùng.
 */
export async function createDropMessageReport(
  db: PrismaClient,
  input: CreateDropMessageReportInput,
): Promise<CreateDropMessageReportResult> {
  return db.$transaction(async (tx) => {
    const targets = await tx.$queryRaw<
      Array<{
        id: string;
        targetUserId: string;
        kind: string;
        body: string;
        createdAt: Date;
        alias: string;
        isHidden: boolean;
      }>
    >`
      SELECT message.id,
             author.user_id AS "targetUserId",
             message.kind,
             message.body,
             message.created_at AS "createdAt",
             author.alias,
             message.is_hidden AS "isHidden"
      FROM drop_messages AS message
      JOIN drop_participants AS viewer
        ON viewer.room_id = message.room_id
       AND viewer.user_id = ${input.reporterId}::uuid
       AND viewer.left_at IS NULL
      JOIN drop_sessions AS session
        ON session.id = viewer.session_id
       AND session.status <> 'MATCHING'
      JOIN drop_participants AS author ON author.id = message.participant_id
      WHERE message.id = ${input.targetId}::uuid
      FOR UPDATE OF message, viewer
    `;

    const target = targets[0];
    if (target === undefined) return { kind: "NOT_FOUND" };

    const snapshot = {
      kind: target.kind,
      body: target.body,
      createdAt: target.createdAt.toISOString(),
      alias: target.alias,
    } satisfies Prisma.InputJsonObject;
    const existing = await tx.moderationReport.findUnique({
      where: {
        reporterId_targetType_targetId: {
          reporterId: input.reporterId,
          targetType: "DROP_MESSAGE",
          targetId: target.id,
        },
      },
      select: { id: true },
    });
    if (existing !== null) return { kind: "DUPLICATE" };
    if (target.isHidden) return { kind: "NOT_FOUND" };
    const report = await tx.moderationReport.create({
      data: {
        reporterId: input.reporterId,
        targetType: "DROP_MESSAGE",
        targetId: target.id,
        targetUserId: target.targetUserId,
        reasonCode: input.reasonCode,
        detail: input.detail,
        evidenceSnapshot: snapshot,
      },
      select: { id: true },
    });

    const countRows = await tx.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(DISTINCT report.reporter_id) AS count
      FROM moderation_reports AS report
      JOIN users AS reporter ON reporter.id = report.reporter_id
      WHERE report.target_type = 'DROP_MESSAGE'
        AND report.target_id = ${target.id}::uuid
        AND report.status IN ('OPEN', 'AUTO_HIDDEN')
        AND reporter.verification_status IN ('DOMAIN_VERIFIED', 'MANUALLY_VERIFIED')
        AND reporter.anonymized_at IS NULL
    `;
    const autoHidden = (countRows[0]?.count ?? 0n) >= 3n;
    if (autoHidden) {
      await tx.$executeRaw`
        UPDATE drop_messages SET is_hidden = true WHERE id = ${target.id}::uuid
      `;
      await tx.$executeRaw`
        UPDATE moderation_reports
        SET status = 'AUTO_HIDDEN'
        WHERE target_type = 'DROP_MESSAGE' AND target_id = ${target.id}::uuid
          AND status = 'OPEN'
      `;
    }
    return { kind: "CREATED", id: report.id, status: autoHidden ? "AUTO_HIDDEN" : "OPEN" };
  });
}

/**
 * Báo cáo tin SAVED của một trong hai bên còn trong hạn lưu; trạng thái CLOSED/EXPIRED không
 * thu hồi quyền đọc lịch sử (API-54/API-69, quyết định #101). Khóa dòng tin để đồng bộ báo cáo
 * đồng thời và worker dọn theo purge_after.
 */
export async function createSavedConnectionMessageReport(
  db: PrismaClient,
  input: CreateDropMessageReportInput,
): Promise<CreateDropMessageReportResult> {
  return db.$transaction(async (tx) => {
    const targets = await tx.$queryRaw<
      Array<{
        id: string;
        targetUserId: string;
        body: string;
        createdAt: Date;
        alias: string;
        isHidden: boolean;
        status: string;
      }>
    >`
      SELECT message.id,
             participant.user_id AS "targetUserId",
             message.body,
             message.created_at AS "createdAt",
             participant.alias,
             message.is_hidden AS "isHidden",
             connection.status
      FROM saved_connection_messages AS message
      JOIN saved_connections AS connection ON connection.id = message.connection_id
      JOIN drop_participants AS viewer
        ON viewer.room_id = connection.room_id
       AND viewer.user_id = ${input.reporterId}::uuid
       AND viewer.is_decider = true
      JOIN drop_participants AS participant ON participant.id = message.participant_id
      WHERE message.id = ${input.targetId}::uuid
        AND message.purge_after > now()
        AND connection.status IN ('OPEN', 'CLOSED', 'EXPIRED')
      FOR UPDATE OF message, connection, viewer
    `;

    const target = targets[0];
    if (target === undefined || target.isHidden) return { kind: "NOT_FOUND" };
    const existing = await tx.moderationReport.findUnique({
      where: {
        reporterId_targetType_targetId: {
          reporterId: input.reporterId,
          targetType: "SAVED_CONNECTION_MESSAGE",
          targetId: target.id,
        },
      },
      select: { id: true },
    });
    if (existing !== null) return { kind: "DUPLICATE" };

    const snapshot = {
      kind: "USER",
      body: target.body,
      createdAt: target.createdAt.toISOString(),
      alias: target.alias,
      connectionStatusAtReport: target.status,
    } satisfies Prisma.InputJsonObject;
    const report = await tx.moderationReport.create({
      data: {
        reporterId: input.reporterId,
        targetType: "SAVED_CONNECTION_MESSAGE",
        targetId: target.id,
        targetUserId: target.targetUserId,
        reasonCode: input.reasonCode,
        detail: input.detail,
        evidenceSnapshot: snapshot,
      },
      select: { id: true },
    });

    const countRows = await tx.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(DISTINCT report.reporter_id) AS count
      FROM moderation_reports AS report
      JOIN users AS reporter ON reporter.id = report.reporter_id
      WHERE report.target_type = 'SAVED_CONNECTION_MESSAGE'
        AND report.target_id = ${target.id}::uuid
        AND report.status IN ('OPEN', 'AUTO_HIDDEN')
        AND reporter.verification_status IN ('DOMAIN_VERIFIED', 'MANUALLY_VERIFIED')
        AND reporter.anonymized_at IS NULL
    `;
    const autoHidden = (countRows[0]?.count ?? 0n) >= 3n;
    if (autoHidden) {
      await tx.$executeRaw`
        UPDATE saved_connection_messages SET is_hidden = true WHERE id = ${target.id}::uuid
      `;
      await tx.$executeRaw`
        UPDATE moderation_reports
        SET status = 'AUTO_HIDDEN'
        WHERE target_type = 'SAVED_CONNECTION_MESSAGE' AND target_id = ${target.id}::uuid
          AND status = 'OPEN'
      `;
    }
    return { kind: "CREATED", id: report.id, status: autoHidden ? "AUTO_HIDDEN" : "OPEN" };
  });
}

/** Báo cáo bài/bình luận có thể đọc; cùng khóa bài như các thao tác Bảng tin. */
export async function createFeedReport(
  db: PrismaClient,
  input: CreateDropMessageReportInput & { readonly targetType: "FEED_POST" | "FEED_COMMENT" },
): Promise<CreateDropMessageReportResult> {
  return db.$transaction(async (tx) => {
    const comment =
      input.targetType === "FEED_COMMENT"
        ? await tx.feedComment.findUnique({
            where: { id: input.targetId },
            select: { postId: true },
          })
        : null;
    if (input.targetType === "FEED_COMMENT" && !comment) return { kind: "NOT_FOUND" };
    const postId = comment?.postId ?? input.targetId;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${postId.toLowerCase()},103))`;
    const post = await tx.feedPost.findUnique({ where: { id: postId } });
    if (!post || post.status !== "VISIBLE") return { kind: "NOT_FOUND" };
    const target =
      input.targetType === "FEED_POST"
        ? post
        : await tx.feedComment.findUnique({ where: { id: input.targetId } });
    if (!target || target.status !== "VISIBLE") return { kind: "NOT_FOUND" };
    const viewer = await tx.user.findUnique({
      where: { id: input.reporterId },
      select: { systemRole: true },
    });
    if (viewer?.systemRole !== "STUDENT") return { kind: "NOT_FOUND" };
    const blocked = await tx.aliasBlock.findFirst({
      where: {
        OR: [
          { blockerId: input.reporterId, blockedUserId: { in: [post.authorId, target.authorId] } },
          { blockedUserId: input.reporterId, blockerId: { in: [post.authorId, target.authorId] } },
        ],
      },
      select: { id: true },
    });
    if (blocked) return { kind: "NOT_FOUND" };
    const existing = await tx.moderationReport.findUnique({
      where: {
        reporterId_targetType_targetId: {
          reporterId: input.reporterId,
          targetType: input.targetType,
          targetId: target.id,
        },
      },
      select: { id: true },
    });
    if (existing) return { kind: "DUPLICATE" };
    const alias = await tx.feedAlias.findUnique({
      where: { postId_userId: { postId, userId: target.authorId } },
      select: { alias: true },
    });
    const snapshot = {
      body: target.body,
      createdAt: target.createdAt.toISOString(),
      alias: alias?.alias ?? "Ẩn danh",
      postId,
      ...(input.targetType === "FEED_COMMENT" && "directionTag" in target
        ? { tag: target.directionTag }
        : {}),
    } satisfies Prisma.InputJsonObject;
    const report = await tx.moderationReport.create({
      data: {
        reporterId: input.reporterId,
        targetType: input.targetType,
        targetId: target.id,
        targetUserId: target.authorId,
        reasonCode: input.reasonCode,
        detail: input.detail,
        evidenceSnapshot: snapshot,
      },
      select: { id: true },
    });
    const count = await tx.moderationReport.count({
      where: {
        targetType: input.targetType,
        targetId: target.id,
        status: { in: ["OPEN", "AUTO_HIDDEN"] },
        reporter: {
          verificationStatus: { in: ["DOMAIN_VERIFIED", "MANUALLY_VERIFIED"] },
          anonymizedAt: null,
        },
      },
    });
    if (count >= 3) {
      if (input.targetType === "FEED_POST")
        await tx.feedPost.update({ where: { id: target.id }, data: { status: "AUTO_HIDDEN" } });
      else
        await tx.feedComment.update({ where: { id: target.id }, data: { status: "AUTO_HIDDEN" } });
      await tx.moderationReport.updateMany({
        where: { targetType: input.targetType, targetId: target.id, status: "OPEN" },
        data: { status: "AUTO_HIDDEN" },
      });
    }
    return { kind: "CREATED", id: report.id, status: count >= 3 ? "AUTO_HIDDEN" : "OPEN" };
  });
}
