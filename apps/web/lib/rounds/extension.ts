// Bộ xử lý API-91: gia hạn nộp bài 24 giờ (B04, QT7, T-051). Hạn, audit và NOTIFY cùng một giao dịch,
// khóa dòng vòng thi để hai yêu cầu đồng thời chỉ một yêu cầu thành công.
import {
  ApiError,
  assertAccess,
  buildNotifyEvent,
  computeExtendedDeadline,
  NOTIFY_MAX_RECIPIENTS,
  type NotifyOutboxEvent,
} from "@ud-nexus/core";
import {
  appendAuditLog,
  toAuditCorrelationId,
  enqueueEvent,
  type Prisma,
  type PrismaClient,
} from "@ud-nexus/db";

import { apiRoute, type ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";

import { extendRoundDeadlineEndpoint } from "./extension-endpoint";

export interface ExtensionDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

const AUDIT_ACTION = "ROUND_DEADLINE_EXTENDED";
const NOTIFICATION_TYPE = "SUBMISSION_EXTENDED";

interface LockedRound {
  readonly id: string;
  readonly competition_id: string;
  readonly status: string;
  readonly seq: number;
  readonly closed_at: Date | null;
  readonly submission_deadline: Date;
  readonly extension_count: number;
}

/** Khóa dòng vòng thi tới hết giao dịch: yêu cầu đồng thời phải chờ rồi thấy `extension_count` mới. */
async function lockRound(tx: Prisma.TransactionClient, roundId: string) {
  const rows = await tx.$queryRaw<LockedRound[]>`
    SELECT id, competition_id, seq, closed_at, status, submission_deadline, extension_count
    FROM rounds WHERE id = ${roundId}::uuid FOR UPDATE`;
  return rows[0];
}

/** Người nhận là thành viên hiện tại của các đội đủ điều kiện dự vòng; chia nhóm theo giới hạn của sự kiện NOTIFY. */
function buildEvents(
  roundId: string,
  recipientIds: readonly string[],
  newDeadline: Date,
): NotifyOutboxEvent[] {
  const events: NotifyOutboxEvent[] = [];
  for (let start = 0; start < recipientIds.length; start += NOTIFY_MAX_RECIPIENTS) {
    events.push(
      buildNotifyEvent({
        aggregateType: "ROUND",
        aggregateId: roundId,
        dedupeKey: `round-extended:${roundId}:${start / NOTIFY_MAX_RECIPIENTS}`,
        type: NOTIFICATION_TYPE,
        eventGroup: "DEADLINE",
        recipientIds: recipientIds.slice(start, start + NOTIFY_MAX_RECIPIENTS),
        title: "Vòng thi được gia hạn nộp bài thêm 24 giờ",
        body: `Hạn nộp mới: ${newDeadline.toISOString()} (UTC).`,
        linkPath: "/competitions",
      }),
    );
  }
  return events;
}

export function createExtendRoundDeadlineHandler(
  deps: ExtensionDeps,
): ApiHandler<typeof extendRoundDeadlineEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());

    const newDeadline = await prisma.$transaction(async (tx) => {
      const round = await lockRound(tx, params.roundId);
      if (round === undefined) throw new ApiError("NOT_FOUND");
      const competition = await tx.competition.findUnique({
        where: { id: round.competition_id },
        select: { id: true, organizerUnitId: true, status: true },
      });
      if (competition === null) throw new ApiError("NOT_FOUND");
      assertAccess(principal, {
        scope: "competition",
        competition,
        roles: ["LEAD", "COLLABORATOR"],
      });

      // Dùng giờ máy chủ sau khi đã giữ khóa, để thứ tự xử lý quyết định ai thắng.
      const now = deps.now();
      const next = computeExtendedDeadline(
        {
          status: round.status,
          closedAt: round.closed_at,
          submissionDeadline: round.submission_deadline,
          extensionCount: round.extension_count,
        },
        now,
      );
      if (competition.status !== "PUBLISHED") throw new ApiError("CONFLICT");
      // Một vòng CLOSED có thể đã chuyển sang chấm trước khi BTC yêu cầu mở lại.
      if (
        round.status === "CLOSED" &&
        (await tx.submission.findFirst({
          where: { roundId: round.id, OR: [{ status: "UNDER_REVIEW" }, { scores: { some: {} } }] },
          select: { id: true },
        }))
      )
        throw new ApiError("CONFLICT", { hint: "Không thể mở lại vòng đã bắt đầu chấm." });
      await tx.round.update({
        where: { id: round.id },
        data: { status: "OPEN", submissionDeadline: next, extensionCount: { increment: 1 } },
      });

      const actorRole = principal.grants.organizerUnits.find(
        (grant) => grant.organizerUnitId === competition.organizerUnitId,
      )?.role;
      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: actorRole ?? "ADMIN",
        action: AUDIT_ACTION,
        targetType: "ROUND",
        targetId: round.id,
        reason: body.reason,
        beforeData: {
          status: round.status,
          submissionDeadline: round.submission_deadline.toISOString(),
          extensionCount: round.extension_count,
        },
        afterData: { status: "OPEN", submissionDeadline: next.toISOString(), extensionCount: 1 },
        correlationId: toAuditCorrelationId(correlationId),
        createdAt: now,
      });

      const previous = await tx.round.findFirst({
        where: { competitionId: competition.id, seq: { lt: round.seq } },
        orderBy: { seq: "desc" },
        select: { id: true },
      });
      const members = await tx.teamMember.findMany({
        where: {
          competitionId: competition.id,
          leftAt: null,
          team: {
            status: { not: "WITHDRAWN" },
            ...(previous
              ? {
                  competitionResults: {
                    some: { roundId: previous.id, status: "PUBLISHED", outcome: "ADVANCED" },
                  },
                }
              : {}),
          },
        },
        select: { userId: true },
        orderBy: { userId: "asc" },
      });
      const recipientIds = [...new Set(members.map((member) => member.userId))];
      for (const event of buildEvents(round.id, recipientIds, next)) {
        await enqueueEvent(tx, event);
      }
      return next;
    });

    return Response.json({ newDeadlineAt: newDeadline.toISOString() });
  };
}

export function extendRoundDeadlineRoute(getDb: () => PrismaClient, clock = () => new Date()) {
  return apiRoute(
    extendRoundDeadlineEndpoint,
    createExtendRoundDeadlineHandler({ prisma: getDb, now: clock }),
  );
}
