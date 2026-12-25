import {
  ApiError,
  buildModerationAppealDecidedEvent,
  buildNotifyEvent,
  nextModerationSanctionLevel,
  pageMeta,
  toSkipTake,
} from "@ud-nexus/core";
import { appendAuditLog, enqueueEvent, toAuditCorrelationId, type Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireAdminSession } from "@/lib/auth/guard";
import { revokeAllUserSessions } from "@/lib/auth/session";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

import type {
  decideModerationAppealEndpoint,
  listModerationAppealsEndpoint,
  listModerationReportsEndpoint,
  resolveModerationReportEndpoint,
} from "./endpoints";
import type { ModerationDeps } from "./deps";

const ACTIVE_REPORT_STATUSES: string[] = ["OPEN", "AUTO_HIDDEN"];
const SANCTION_LEVELS = ["WARNING", "ANON_RESTRICT_7D", "ACCOUNT_LOCK"] as const;
type SanctionLevel = (typeof SANCTION_LEVELS)[number];
type TargetType =
  | "FEED_POST"
  | "FEED_COMMENT"
  | "DROP_MESSAGE"
  | "SAVED_CONNECTION_MESSAGE"
  | "FEED_CONNECTION_MESSAGE";

const EMPTY_SANCTIONS = { WARNING: 0, ANON_RESTRICT_7D: 0, ACCOUNT_LOCK: 0 } as const;

export function createListModerationReportsHandler(
  deps: Pick<ModerationDeps, "prisma" | "now">,
): ApiHandler<typeof listModerationReportsEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    await requireAdminSession(prisma, request, deps.now());
    const where: Prisma.ModerationReportWhereInput = {
      status: query.status ?? { in: ACTIVE_REPORT_STATUSES },
      ...(query.targetType === undefined ? {} : { targetType: query.targetType }),
    };
    const { skip, take } = toSkipTake(query);
    const groups = await prisma.moderationReport.groupBy({
      by: ["targetType", "targetId"],
      where,
      _count: { _all: true },
      _min: { createdAt: true },
      orderBy: [{ _min: { createdAt: "asc" } }, { targetType: "asc" }, { targetId: "asc" }],
      skip,
      take,
    });
    const keys = groups.map((group) => ({
      targetType: group.targetType,
      targetId: group.targetId,
    }));
    const rows =
      keys.length === 0
        ? []
        : await prisma.moderationReport.findMany({
            where: { OR: keys.map((key) => ({ ...key, status: where.status })) },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: {
              id: true,
              targetType: true,
              targetId: true,
              targetUserId: true,
              status: true,
              reasonCode: true,
              detail: true,
              evidenceSnapshot: true,
              createdAt: true,
            },
          });
    const targetUsers = [...new Set(rows.map((row) => row.targetUserId))];
    const history =
      targetUsers.length === 0
        ? []
        : await prisma.sanction.findMany({
            where: {
              userId: { in: targetUsers },
              report: { is: { status: "RESOLVED_VIOLATION" } },
            },
            select: { userId: true, level: true, appeal: { select: { status: true } } },
          });
    const sanctionCounts = new Map<
      string,
      { WARNING: number; ANON_RESTRICT_7D: number; ACCOUNT_LOCK: number }
    >();
    for (const sanction of history) {
      if (sanction.appeal?.status === "ACCEPTED") continue;
      if (!SANCTION_LEVELS.includes(sanction.level as SanctionLevel)) continue;
      const count = sanctionCounts.get(sanction.userId) ?? { ...EMPTY_SANCTIONS };
      count[sanction.level as SanctionLevel] += 1;
      sanctionCounts.set(sanction.userId, count);
    }
    const firstByTarget = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const key = targetKey(row.targetType, row.targetId);
      if (!firstByTarget.has(key)) firstByTarget.set(key, row);
    }
    const data = groups.flatMap((group) => {
      const first = firstByTarget.get(targetKey(group.targetType, group.targetId));
      if (first === undefined) return [];
      const targetRows = rows.filter(
        (row) => row.targetType === group.targetType && row.targetId === group.targetId,
      );
      return [
        {
          reportId: first.id,
          targetType: first.targetType as TargetType,
          targetId: first.targetId,
          status: targetRows.some((row) => row.status === "AUTO_HIDDEN")
            ? "AUTO_HIDDEN"
            : first.status,
          createdAt: first.createdAt.toISOString(),
          reportCount: group._count._all,
          reasons: [
            ...new Map(
              targetRows.map((row) => [
                JSON.stringify([row.reasonCode, row.detail]),
                { code: row.reasonCode, detail: row.detail },
              ]),
            ).values(),
          ],
          evidenceSnapshot: asJsonRecord(first.evidenceSnapshot),
          priorSanctionsSummary: sanctionCounts.get(first.targetUserId) ?? { ...EMPTY_SANCTIONS },
        },
      ];
    });
    const statuses = query.status === undefined ? [...ACTIVE_REPORT_STATUSES] : [query.status];
    const totalRows = await prisma.$queryRaw<{ total: bigint }[]>`
      SELECT count(*) AS total
      FROM (
        SELECT target_type, target_id
        FROM moderation_reports
        WHERE status = ANY(${statuses}::varchar[])
          AND (${query.targetType ?? null}::varchar IS NULL OR target_type = ${query.targetType ?? null})
        GROUP BY target_type, target_id
      ) AS target_groups
    `;
    const total = Number(totalRows[0]?.total ?? 0n);
    return Response.json(
      { data, meta: pageMeta(query, total) },
      { headers: { "cache-control": "no-store" } },
    );
  };
}

async function recalculateAccountStatus(
  tx: Prisma.TransactionClient,
  userId: string,
  now: Date,
): Promise<"ACTIVE" | "ANON_RESTRICTED" | "SUSPENDED"> {
  const sanctions = await tx.sanction.findMany({
    where: {
      userId,
      revokedAt: null,
      startsAt: { lte: now },
      OR: [{ endsAt: null }, { endsAt: { gt: now } }],
    },
    select: { level: true, endsAt: true },
  });
  const activeRestrictions = sanctions
    .filter((sanction) => sanction.level === "ANON_RESTRICT_7D" && sanction.endsAt !== null)
    .map((sanction) => sanction.endsAt!);
  const accountStatus = sanctions.some((sanction) => sanction.level === "ACCOUNT_LOCK")
    ? "SUSPENDED"
    : activeRestrictions.length > 0
      ? "ANON_RESTRICTED"
      : "ACTIVE";
  await tx.user.update({
    where: { id: userId },
    data: {
      accountStatus,
      anonRestrictedUntil:
        activeRestrictions.length === 0
          ? null
          : new Date(Math.max(...activeRestrictions.map((end) => end.getTime()))),
    },
  });
  return accountStatus;
}

export function createResolveModerationReportHandler(
  deps: ModerationDeps,
): ApiHandler<typeof resolveModerationReportEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const admin = await requireAdminSession(prisma, request, deps.now());
    const now = deps.now();
    const result = await prisma.$transaction(async (tx) => {
      const selected = await tx.moderationReport.findUnique({
        where: { id: params.reportId },
        select: { id: true, targetType: true, targetId: true, targetUserId: true, status: true },
      });
      if (selected === null) throw new ApiError("NOT_FOUND");
      if (!ACTIVE_REPORT_STATUSES.includes(selected.status)) {
        throw new ApiError("CONFLICT");
      }
      const targetExists = await lockReportedTarget(
        tx,
        selected.targetType as TargetType,
        selected.targetId,
      );
      if (!targetExists) throw new ApiError("NOT_FOUND");
      const removedByAuthor = await isPostRemoved(
        tx,
        selected.targetType as TargetType,
        selected.targetId,
      );
      await lockUserIdentityForUpdate(tx, selected.targetUserId);
      const activeReports = await tx.moderationReport.findMany({
        where: {
          targetType: selected.targetType,
          targetId: selected.targetId,
          status: { in: [...ACTIVE_REPORT_STATUSES] },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, targetUserId: true },
      });
      if (
        activeReports.length === 0 ||
        !activeReports.some((report) => report.id === selected.id)
      ) {
        throw new ApiError("CONFLICT");
      }
      if (activeReports.some((report) => report.targetUserId !== selected.targetUserId)) {
        throw new ApiError("CONFLICT");
      }
      const targetUser = await tx.user.findUnique({
        where: { id: selected.targetUserId },
        select: { id: true, anonymizedAt: true },
      });
      if (targetUser === null || targetUser.anonymizedAt !== null) throw new ApiError("NOT_FOUND");

      let sanctionLevel: SanctionLevel | null = null;
      let suspendedUserId: string | null = null;
      if (body.verdict === "VIOLATION") {
        const sanctions = await tx.sanction.findMany({
          where: {
            userId: selected.targetUserId,
            report: { is: { status: "RESOLVED_VIOLATION" } },
          },
          select: { level: true, appeal: { select: { status: true } } },
        });
        const priorCount = sanctions.filter(
          (sanction) => sanction.appeal?.status !== "ACCEPTED",
        ).length;
        sanctionLevel = nextModerationSanctionLevel(priorCount);
        if (body.sanctionLevel !== sanctionLevel) throw new ApiError("CONFLICT");
      }

      const reportIds = activeReports.map((report) => report.id);
      const nextReportStatus =
        body.verdict === "VIOLATION" ? "RESOLVED_VIOLATION" : "RESOLVED_DISMISSED";
      await tx.moderationReport.updateMany({
        where: { id: { in: reportIds }, status: { in: [...ACTIVE_REPORT_STATUSES] } },
        data: { status: nextReportStatus, resolvedById: admin.user.id, resolvedAt: now },
      });
      await applyContentDecision(
        tx,
        selected.targetType as TargetType,
        selected.targetId,
        body.verdict,
      );

      if (sanctionLevel !== null) {
        const endsAt =
          sanctionLevel === "ANON_RESTRICT_7D"
            ? new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
            : null;
        await tx.sanction.create({
          data: {
            userId: selected.targetUserId,
            reportId: selected.id,
            level: sanctionLevel,
            reason: body.note!,
            startsAt: now,
            endsAt,
            issuedById: admin.user.id,
          },
        });
        if (sanctionLevel === "ANON_RESTRICT_7D") {
          await recalculateAccountStatus(tx, selected.targetUserId, now);
        } else if (sanctionLevel === "ACCOUNT_LOCK") {
          const updated = await tx.user.updateMany({
            where: { id: selected.targetUserId, anonymizedAt: null },
            data: { accountStatus: "SUSPENDED" },
          });
          if (updated.count === 0) throw new ApiError("NOT_FOUND");
          await revokeAllUserSessions(tx, selected.targetUserId, "ACCOUNT_LOCKED", now);
          suspendedUserId = selected.targetUserId;
        }
      }

      await enqueueEvent(tx, {
        ...buildNotifyEvent({
          aggregateType: "MODERATION_REPORT",
          aggregateId: selected.id,
          dedupeKey: `moderation:${selected.id}:${body.verdict}`,
          type: "MODERATION_RESOLVED",
          eventGroup: "ROLE_EVENTS",
          recipientIds: [selected.targetUserId],
          title: "Báo cáo liên quan đến nội dung của bạn đã được xử lý",
          body:
            body.verdict === "VIOLATION"
              ? "Đã có quyết định xử lý vi phạm về nội dung bạn đăng."
              : "Báo cáo đã bị bác bỏ và nội dung được khôi phục nếu đang bị tự ẩn.",
          linkPath: "/notifications",
        }),
        correlationId: toAuditCorrelationId(correlationId),
        availableAt: now,
      });

      await appendAuditLog(tx, {
        actorId: admin.user.id,
        actorRole: "ADMIN",
        action: "MODERATION_REPORT_RESOLVED",
        targetType: "MODERATION_REPORT",
        targetId: selected.id,
        reason: body.note ?? null,
        correlationId: toAuditCorrelationId(correlationId),
        beforeData: { status: selected.status, activeReportCount: activeReports.length },
        afterData: {
          status: nextReportStatus,
          resolvedReportCount: activeReports.length,
          sanctionLevel,
          removedByAuthor,
        },
        createdAt: now,
      });
      return { resolvedReportCount: activeReports.length, sanctionLevel, suspendedUserId };
    });
    if (result.suspendedUserId !== null) {
      // Giao dịch đã commit: tài khoản đã khóa và phiên đã thu hồi. Phát lỗi chỉ ghi log, vì trả 500 sẽ
      // khiến Admin thử lại và gặp 409; Realtime tự ngắt kết nối ở lượt kiểm lại phiên định kỳ.
      try {
        await deps.publishSuspended(result.suspendedUserId);
      } catch (error) {
        deps.logger.error("[web] Không phát được sự kiện khóa tài khoản sang Realtime", {
          correlationId,
          error,
        });
      }
    }
    return Response.json({
      reportId: params.reportId,
      resolvedReportCount: result.resolvedReportCount,
      verdict: body.verdict,
      sanctionLevel: result.sanctionLevel,
    });
  };
}

export function createListModerationAppealsHandler(
  deps: Pick<ModerationDeps, "prisma" | "now">,
): ApiHandler<typeof listModerationAppealsEndpoint> {
  return async ({ request, query }) => {
    const prisma = deps.prisma();
    await requireAdminSession(prisma, request, deps.now());
    const where: Prisma.AppealWhereInput =
      query.status === undefined ? {} : { status: query.status };
    const { skip, take } = toSkipTake(query);
    const [rows, total] = await prisma.$transaction([
      prisma.appeal.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        select: {
          id: true,
          status: true,
          statement: true,
          createdAt: true,
          sanction: { select: { level: true, endsAt: true } },
        },
      }),
      prisma.appeal.count({ where }),
    ]);
    return Response.json(
      {
        data: rows.map((row) => ({
          appealId: row.id,
          status: row.status,
          statement: row.statement,
          createdAt: row.createdAt.toISOString(),
          sanctionLevel: row.sanction.level,
          sanctionEndsAt: row.sanction.endsAt?.toISOString() ?? null,
        })),
        meta: pageMeta(query, total),
      },
      { headers: { "cache-control": "no-store" } },
    );
  };
}

export function createDecideModerationAppealHandler(
  deps: Pick<ModerationDeps, "prisma" | "now">,
): ApiHandler<typeof decideModerationAppealEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const admin = await requireAdminSession(prisma, request, deps.now());
    const now = deps.now();
    const result = await prisma.$transaction(async (tx) => {
      const appeal = await tx.appeal.findUnique({
        where: { id: params.appealId },
        select: {
          id: true,
          userId: true,
          status: true,
          sanction: {
            select: {
              id: true,
              level: true,
              revokedAt: true,
              report: { select: { id: true, targetType: true, targetId: true } },
            },
          },
        },
      });
      if (appeal === null) throw new ApiError("NOT_FOUND");
      if (appeal.status !== "PENDING") throw new ApiError("CONFLICT");
      // Khóa nội dung trước danh tính, cùng thứ tự với API-125.
      const { report } = appeal.sanction;
      const restorable =
        body.decision === "ACCEPT" && body.restoreContent === true && report !== null
          ? await lockRemovedContent(tx, report)
          : false;
      await lockUserIdentityForUpdate(tx, appeal.userId);
      const changed = await tx.appeal.updateMany({
        where: { id: appeal.id, status: "PENDING" },
        data: {
          status: body.decision === "ACCEPT" ? "ACCEPTED" : "REJECTED",
          decidedById: admin.user.id,
          decisionNote: body.note,
          decidedAt: now,
        },
      });
      if (changed.count !== 1) throw new ApiError("CONFLICT");

      let accountStatus: "ACTIVE" | "ANON_RESTRICTED" | "SUSPENDED";
      if (body.decision === "ACCEPT") {
        const revoked = await tx.sanction.updateMany({
          where: { id: appeal.sanction.id, revokedAt: null },
          data: { revokedAt: now },
        });
        if (revoked.count !== 1) throw new ApiError("CONFLICT");
        accountStatus = await recalculateAccountStatus(tx, appeal.userId, now);
      } else {
        const user = await tx.user.findUnique({
          where: { id: appeal.userId },
          select: { accountStatus: true },
        });
        if (user === null) throw new ApiError("NOT_FOUND");
        accountStatus = user.accountStatus as typeof accountStatus;
      }
      const contentRestored =
        restorable && report !== null
          ? await restoreContent(tx, report.targetType as TargetType, report.targetId)
          : false;
      await enqueueEvent(tx, {
        ...buildModerationAppealDecidedEvent({
          appealId: appeal.id,
          userId: appeal.userId,
          decision: body.decision,
          contentRestored,
        }),
        correlationId: toAuditCorrelationId(correlationId),
        availableAt: now,
      });
      await appendAuditLog(tx, {
        actorId: admin.user.id,
        actorRole: "ADMIN",
        action:
          body.decision === "ACCEPT" ? "MODERATION_APPEAL_ACCEPTED" : "MODERATION_APPEAL_REJECTED",
        targetType: "APPEAL",
        targetId: appeal.id,
        reason: body.note,
        correlationId: toAuditCorrelationId(correlationId),
        beforeData: { status: "PENDING", sanctionLevel: appeal.sanction.level },
        afterData: {
          status: body.decision === "ACCEPT" ? "ACCEPTED" : "REJECTED",
          accountStatus,
          contentRestored,
        },
        createdAt: now,
      });
      return {
        status: body.decision === "ACCEPT" ? ("ACCEPTED" as const) : ("REJECTED" as const),
        accountStatus,
        contentRestored,
      };
    });
    return Response.json({ appealId: params.appealId, ...result });
  };
}

function targetKey(targetType: string, targetId: string): string {
  return `${targetType}:${targetId}`;
}

function asJsonRecord(value: Prisma.JsonValue): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}

async function lockReportedTarget(
  tx: Prisma.TransactionClient,
  targetType: TargetType,
  targetId: string,
): Promise<boolean> {
  if (targetType === "FEED_POST" || targetType === "FEED_COMMENT") {
    const postId =
      targetType === "FEED_POST"
        ? targetId
        : (await tx.feedComment.findUnique({ where: { id: targetId }, select: { postId: true } }))
            ?.postId;
    if (postId === undefined) return false;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${postId.toLowerCase()},103))`;
    return targetType === "FEED_POST"
      ? (await tx.feedPost.findUnique({ where: { id: targetId }, select: { id: true } })) !== null
      : (await tx.feedComment.findUnique({ where: { id: targetId }, select: { id: true } })) !==
          null;
  }
  const rows =
    targetType === "DROP_MESSAGE"
      ? await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM drop_messages WHERE id = ${targetId}::uuid FOR UPDATE`
      : targetType === "SAVED_CONNECTION_MESSAGE"
        ? await tx.$queryRaw<
            { id: string }[]
          >`SELECT id FROM saved_connection_messages WHERE id = ${targetId}::uuid FOR UPDATE`
        : await tx.$queryRaw<
            { id: string }[]
          >`SELECT id FROM feed_connection_messages WHERE id = ${targetId}::uuid FOR UPDATE`;
  return rows.length > 0;
}

async function applyContentDecision(
  tx: Prisma.TransactionClient,
  targetType: TargetType,
  targetId: string,
  verdict: "VIOLATION" | "DISMISS",
): Promise<void> {
  if (targetType === "FEED_POST") {
    if (verdict === "VIOLATION") {
      await tx.feedPost.update({ where: { id: targetId }, data: { status: "REMOVED" } });
    } else {
      await tx.feedPost.updateMany({
        where: { id: targetId, status: "AUTO_HIDDEN" },
        data: { status: "VISIBLE" },
      });
    }
  } else if (targetType === "FEED_COMMENT") {
    if (verdict === "VIOLATION") {
      await tx.feedComment.update({ where: { id: targetId }, data: { status: "REMOVED" } });
    } else {
      await tx.feedComment.updateMany({
        where: { id: targetId, status: "AUTO_HIDDEN" },
        data: { status: "VISIBLE" },
      });
    }
  } else if (targetType === "DROP_MESSAGE") {
    await tx.dropMessage.update({
      where: { id: targetId },
      data: { isHidden: verdict === "VIOLATION" },
    });
  } else if (targetType === "SAVED_CONNECTION_MESSAGE") {
    await tx.savedConnectionMessage.update({
      where: { id: targetId },
      data: { isHidden: verdict === "VIOLATION" },
    });
  } else {
    await tx.feedConnectionMessage.update({
      where: { id: targetId },
      data: { isHidden: verdict === "VIOLATION" },
    });
  }
}

/** Chỉ bài đăng cho tác giả tự xóa; khi đó trạng thái đã là REMOVED trước khi có kết luận vi phạm. */
async function isPostRemoved(
  tx: Prisma.TransactionClient,
  targetType: TargetType,
  targetId: string,
): Promise<boolean> {
  if (targetType !== "FEED_POST") return false;
  const post = await tx.feedPost.findUnique({ where: { id: targetId }, select: { status: true } });
  return post?.status === "REMOVED";
}

/** Khóa nội dung bị gỡ; trả false khi nội dung không còn hoặc do chính tác giả xóa. */
async function lockRemovedContent(
  tx: Prisma.TransactionClient,
  report: { readonly id: string; readonly targetType: string; readonly targetId: string },
): Promise<boolean> {
  if (!(await lockReportedTarget(tx, report.targetType as TargetType, report.targetId))) {
    return false;
  }
  const resolved = await tx.auditLog.findFirst({
    where: {
      action: "MODERATION_REPORT_RESOLVED",
      targetType: "MODERATION_REPORT",
      targetId: report.id,
    },
    select: { afterData: true },
  });
  return asJsonRecord(resolved?.afterData ?? null).removedByAuthor !== true;
}

async function restoreContent(
  tx: Prisma.TransactionClient,
  targetType: TargetType,
  targetId: string,
): Promise<boolean> {
  const removed = { where: { id: targetId, status: "REMOVED" }, data: { status: "VISIBLE" } };
  const hidden = { where: { id: targetId, isHidden: true }, data: { isHidden: false } };
  const { count } =
    targetType === "FEED_POST"
      ? await tx.feedPost.updateMany(removed)
      : targetType === "FEED_COMMENT"
        ? await tx.feedComment.updateMany(removed)
        : targetType === "DROP_MESSAGE"
          ? await tx.dropMessage.updateMany(hidden)
          : targetType === "SAVED_CONNECTION_MESSAGE"
            ? await tx.savedConnectionMessage.updateMany(hidden)
            : await tx.feedConnectionMessage.updateMany(hidden);
  return count > 0;
}
