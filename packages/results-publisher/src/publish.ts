// Công bố kết quả theo vòng (B09, QT10, T-065). Web (API-104) và Worker (job hẹn giờ) cùng gọi các
// hàm này nên chỉ có một đường chuyển STAGED → PUBLISHED. CSDL là nguồn sự thật: hàng đợi chỉ là tín
// hiệu, mọi quyết định đọc lại trạng thái dưới khóa dòng `rounds` ngay trong giao dịch.
//
// Thứ tự ghi trong một giao dịch: kết quả (Lớp 1 + Lớp 2 cùng một dòng, nên công bố là đổi trạng thái)
// → mốc vòng → audit (`appendAuditLog` chung với #51) → Outbox thông báo. Thành tích/huy hiệu trên hồ sơ không có bảng riêng: hồ sơ đọc
// từ `competition_results` đã PUBLISHED nên việc "gắn" xảy ra cùng bước đầu và không thể cấp trùng.
import { createHash, randomUUID } from "node:crypto";

import {
  ApiError,
  buildResultsPublishedEvent,
  buildNotifyEvent,
  decideDuePublish,
  decidePublishRequest,
} from "@ud-nexus/core";
import {
  appendAuditLog,
  toAuditCorrelationId,
  enqueueEvent,
  type Prisma,
  type PrismaClient,
} from "@ud-nexus/db";

import { councilApproved } from "./council";
import { scoresFinalized } from "./scoring";

type Tx = Prisma.TransactionClient;

/** Điểm ghi audit chung (`appendAuditLog` của @ud-nexus/db); test tiêm bộ ghi lỗi để thử rollback. */
export type AuditWriter = typeof appendAuditLog;

export const RESULTS_PUBLISHED_ACTION = "RESULTS_PUBLISHED";
export const RESULTS_SCHEDULED_ACTION = "RESULTS_PUBLISH_SCHEDULED";
export const RESULTS_DRAFT_MISSING_ACTION = "RESULTS_DRAFT_MISSING";
export const RESULTS_SCORES_NOT_FINALIZED_ACTION = "RESULTS_SCORES_NOT_FINALIZED";
const SYSTEM_ROLE = "SYSTEM";
const ROUND_TARGET = "ROUND";

export interface PublisherDeps {
  /** Mặc định `appendAuditLog`; chỉ test thay để chèn lỗi. */
  readonly audit?: AuditWriter;
}

interface LockedRound {
  readonly id: string;
  readonly competitionId: string;
  readonly name: string;
  readonly resultsPublishAt: Date | null;
  readonly resultsPublishedAt: Date | null;
}

/**
 * Khóa cuộc thi rồi dòng vòng tới hết giao dịch: các lần công bố/hẹn giờ của cùng vòng chạy lần lượt.
 * Thứ tự cuộc thi → vòng giống API-101/102 (`lockJudgingCompetition` rồi `rounds FOR UPDATE`) để lưu
 * dự thảo và công bố không khóa chéo nhau.
 */
async function lockRound(tx: Tx, roundId: string): Promise<LockedRound | null> {
  const owners = await tx.$queryRaw<{ id: string }[]>`SELECT c.id FROM competitions c
    JOIN rounds r ON r.competition_id = c.id WHERE r.id = ${roundId}::uuid FOR UPDATE OF c`;
  if (owners.length === 0) return null;
  const rows = await tx.$queryRaw<
    {
      id: string;
      competition_id: string;
      name: string;
      results_publish_at: Date | null;
      results_published_at: Date | null;
    }[]
  >`SELECT id, competition_id, name, results_publish_at, results_published_at
    FROM rounds WHERE id = ${roundId}::uuid FOR UPDATE`;
  const row = rows[0];
  if (row === undefined) return null;
  return {
    id: row.id,
    competitionId: row.competition_id,
    name: row.name,
    resultsPublishAt: row.results_publish_at,
    resultsPublishedAt: row.results_published_at,
  };
}

const countStaged = (tx: Tx, roundId: string) =>
  tx.competitionResult.count({ where: { roundId, status: "STAGED" } });

// Cả công bố ngay, hẹn giờ và job đến giờ đều kiểm tra trên cùng vòng đã khóa. Tập đội phải có dự
// thảo trùng tập API-101/102 (T-064): bài SUBMITTED/UNDER_REVIEW của vòng, bỏ qua đội đã rút.
async function draftCoversRound(tx: Tx, round: LockedRound): Promise<boolean> {
  // Giữ các dòng hiện có ổn định giữa bước kiểm tra và công bố. Khóa
  // FOR UPDATE trên vòng đã tuần tự hóa việc thêm dòng qua khóa ngoại.
  await tx.$queryRaw`SELECT id FROM competition_results WHERE round_id = ${round.id}::uuid ORDER BY id FOR UPDATE`;
  await tx.$queryRaw`SELECT s.id FROM submissions s JOIN teams t ON t.id = s.team_id
    WHERE s.round_id = ${round.id}::uuid ORDER BY s.id FOR SHARE OF s, t`;
  const missing = await tx.submission.findFirst({
    where: {
      roundId: round.id,
      status: { in: ["SUBMITTED", "UNDER_REVIEW"] },
      team: {
        status: { not: "WITHDRAWN" },
        competitionResults: { none: { roundId: round.id, status: "STAGED" } },
      },
    },
    select: { id: true },
  });
  const extra = await tx.competitionResult.findFirst({
    where: {
      roundId: round.id,
      status: "STAGED",
      OR: [
        { competitionId: { not: round.competitionId } },
        { team: { status: "WITHDRAWN" } },
        {
          team: {
            submissions: {
              none: { roundId: round.id, status: { in: ["SUBMITTED", "UNDER_REVIEW"] } },
            },
          },
        },
      ],
    },
    select: { id: true },
  });
  return !missing && !extra;
}

/** Công bố ngay và đặt lịch: dự thảo phủ đúng tập đội, rồi điểm đã chốt (quyết định của TV1 ở #304). */
async function assertPublishable(tx: Tx, round: LockedRound) {
  if (!(await draftCoversRound(tx, round)))
    throw new ApiError("CONFLICT", {
      hint: "Tập dự thảo phải khớp các đội có bài nộp hợp lệ của vòng.",
    });
  if (!(await scoresFinalized(tx, round))) throw new ApiError("SCORES_NOT_FINALIZED");
  if (!(await councilApproved(tx, round.id)))
    throw new ApiError("CONFLICT", { hint: "Cần Trưởng BGK xác nhận bản dự thảo hiện tại." });
}

/** Dùng cùng mốc với competition_results.published_at, kể cả khi thành viên rời rồi vào lại. */
export function membersAtPublication(
  db: Pick<Tx, "teamMember">,
  competitionId: string,
  teamIds: string[],
  publishedAt: Date,
) {
  return db.teamMember.findMany({
    where: {
      competitionId,
      teamId: { in: teamIds },
      joinedAt: { lte: publishedAt },
      OR: [{ leftAt: null }, { leftAt: { gt: publishedAt } }],
    },
    select: { teamId: true, userId: true },
    distinct: ["teamId", "userId"],
    orderBy: [{ teamId: "asc" }, { userId: "asc" }],
  });
}

/** Phạm vi của vòng để Web kiểm quyền BTC; `organizerUnitId` lấy từ CSDL, không từ đầu vào. */
export async function findRoundScope(db: Pick<PrismaClient, "round">, roundId: string) {
  const round = await db.round.findUnique({
    where: { id: roundId },
    select: { id: true, competitionId: true, competition: { select: { organizerUnitId: true } } },
  });
  if (round === null) return null;
  return {
    roundId: round.id,
    competitionId: round.competitionId,
    organizerUnitId: round.competition.organizerUnitId,
  };
}

interface PublishContext {
  readonly actorId: string;
  readonly actorRole: string;
  readonly trigger: "MANUAL" | "SCHEDULED";
  readonly receipt?: string;
  readonly correlationId?: string | null;
  readonly now: Date;
  readonly audit: AuditWriter;
}

async function publishLocked(tx: Tx, round: LockedRound, ctx: PublishContext) {
  const { now } = ctx;
  // Bước 1: Lớp 1 + Lớp 2. Chỉ những dòng còn STAGED, và tập này là nguồn cho mọi bước sau.
  const published = await tx.competitionResult.updateManyAndReturn({
    where: { roundId: round.id, status: "STAGED" },
    data: { status: "PUBLISHED", publishedAt: now },
    select: { teamId: true, outcome: true },
  });
  if (published.length === 0) throw new ApiError("CONFLICT");

  // Bước 2: mốc của đúng vòng này. Điều kiện `IS NULL` chặn chuyển trạng thái lần hai.
  const { count } = await tx.round.updateMany({
    where: { id: round.id, resultsPublishedAt: null },
    data: { resultsPublishedAt: now },
  });
  if (count !== 1) throw new ApiError("RESULTS_ALREADY_PUBLISHED");

  // Vòng cuối xác định theo seq, kể cả khi các vòng không được đánh số liên tục.
  const last = await tx.round.findFirst({
    where: { competitionId: round.competitionId },
    orderBy: { seq: "desc" },
    select: { id: true },
  });
  if (last?.id === round.id) {
    await tx.competition.updateMany({
      where: {
        id: round.competitionId,
        status: { in: ["PUBLISHED", "JUDGING", "RESULTS_STAGED"] },
      },
      data: { status: "RESULTS_PUBLISHED" },
    });
  }

  // Bước 3: audit, chỉ ID và số đếm (QT12).
  const outcomes: Record<string, number> = {};
  for (const { outcome } of published) outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
  await ctx.audit(tx, {
    actorId: ctx.actorId,
    actorRole: ctx.actorRole,
    action: RESULTS_PUBLISHED_ACTION,
    targetType: ROUND_TARGET,
    targetId: round.id,
    afterData: {
      roundId: round.id,
      competitionId: round.competitionId,
      publishedAt: now.toISOString(),
      trigger: ctx.trigger,
      ...(ctx.receipt && { receipt: ctx.receipt }),
      resultCount: published.length,
      outcomes,
    },
    correlationId: toAuditCorrelationId(ctx.correlationId),
    createdAt: now,
  });

  // Bước 4: Outbox. Một sự kiện mỗi đội, khóa theo (vòng, đội) nên không bao giờ báo trùng.
  const teamIds = published.map((row) => row.teamId);
  const members = await membersAtPublication(tx, round.competitionId, teamIds, now);
  const byTeam = new Map<string, string[]>();
  for (const { teamId, userId } of members) {
    byTeam.set(teamId, [...(byTeam.get(teamId) ?? []), userId]);
  }
  for (const [teamId, recipientIds] of byTeam) {
    await enqueueEvent(
      tx,
      buildResultsPublishedEvent({
        roundId: round.id,
        teamId,
        roundName: round.name,
        recipientIds,
      }),
    );
  }
  return { publishedAt: now, resultCount: published.length };
}

export interface RequestPublishInput {
  readonly roundId: string;
  readonly actorId: string;
  /** Vai trò ghi vào audit, ví dụ LEAD hoặc COLLABORATOR. */
  readonly actorRole: string;
  /** Giờ hẹn; null là công bố ngay. */
  readonly publishAt: Date | null;
  readonly cancelSchedule?: boolean;
  readonly idempotencyKey?: string | null;
  readonly now: Date;
  readonly correlationId?: string;
}

export type RequestPublishResult = { readonly replayed?: true } & (
  | {
      readonly status: "PUBLISHED";
      readonly roundId: string;
      readonly publishedAt: Date;
      readonly resultCount: number;
    }
  | { readonly status: "CANCELLED"; readonly roundId: string }
  | { readonly status: "SCHEDULED"; readonly roundId: string; readonly publishAt: Date }
);

// Đọc dưới khóa vòng. Lần thử lại sau khi Redis mất dữ liệu không được ghi đè lịch mới.
async function replayRequest(
  tx: Tx,
  input: RequestPublishInput,
  roundId: string,
  receipt: string,
): Promise<RequestPublishResult | null> {
  const prior = await tx.auditLog.findFirst({
    where: {
      targetType: ROUND_TARGET,
      targetId: roundId,
      actorId: input.actorId,
      action: {
        in: [RESULTS_SCHEDULED_ACTION, "RESULTS_PUBLISH_CANCELLED", RESULTS_PUBLISHED_ACTION],
      },
      afterData: { path: ["receipt"], equals: receipt },
      createdAt: { gt: new Date(input.now.getTime() - 86_400_000) },
    },
    orderBy: { id: "desc" },
    select: { action: true, afterData: true },
  });
  if (!prior) return null;
  const data = prior.afterData;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    if (input.cancelSchedule && !input.publishAt && prior.action === "RESULTS_PUBLISH_CANCELLED")
      return { status: "CANCELLED", roundId, replayed: true };
    if (
      !input.cancelSchedule &&
      input.publishAt &&
      prior.action === RESULTS_SCHEDULED_ACTION &&
      data.publishAt === input.publishAt.toISOString()
    )
      return { status: "SCHEDULED", roundId, publishAt: input.publishAt, replayed: true };
    if (
      !input.cancelSchedule &&
      !input.publishAt &&
      prior.action === RESULTS_PUBLISHED_ACTION &&
      typeof data.publishedAt === "string" &&
      typeof data.resultCount === "number"
    )
      return {
        status: "PUBLISHED",
        roundId,
        publishedAt: new Date(data.publishedAt),
        resultCount: data.resultCount,
        replayed: true,
      };
  }
  throw new ApiError("CONFLICT", { message: "Idempotency-Key đã được dùng cho yêu cầu khác." });
}

/**
 * API-104. Nơi gọi đã kiểm quyền BTC bằng `findRoundScope`. Công bố ngay hoặc ghi giờ hẹn; lỗi ở bất kỳ
 * bước nào thì cả giao dịch hoàn tác và kết quả vẫn STAGED. Lịch BullMQ do Worker dựng từ CSDL.
 */
export async function requestResultsPublish(
  prisma: PrismaClient,
  input: RequestPublishInput,
  deps: PublisherDeps = {},
): Promise<RequestPublishResult> {
  const audit = deps.audit ?? appendAuditLog;
  return prisma.$transaction(async (tx) => {
    const round = await lockRound(tx, input.roundId);
    if (round === null) throw new ApiError("NOT_FOUND");
    const receipt = input.idempotencyKey
      ? createHash("sha256").update(input.idempotencyKey).digest("hex")
      : undefined;
    if (receipt) {
      const prior = await replayRequest(tx, input, round.id, receipt);
      if (prior) return prior;
    }
    if (input.cancelSchedule) {
      if (round.resultsPublishedAt !== null) throw new ApiError("RESULTS_ALREADY_PUBLISHED");
      if (round.resultsPublishAt === null || input.publishAt !== null)
        throw new ApiError("CONFLICT");
      await tx.round.update({ where: { id: round.id }, data: { resultsPublishAt: null } });
      await audit(tx, {
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: "RESULTS_PUBLISH_CANCELLED",
        targetType: ROUND_TARGET,
        targetId: round.id,
        beforeData: { publishAt: round.resultsPublishAt.toISOString() },
        afterData: {
          roundId: round.id,
          competitionId: round.competitionId,
          publishAt: null,
          ...(receipt && { receipt }),
        },
        correlationId: toAuditCorrelationId(input.correlationId ?? randomUUID()),
        createdAt: input.now,
      });
      return { status: "CANCELLED", roundId: round.id };
    }
    const decision = decidePublishRequest({
      resultsPublishedAt: round.resultsPublishedAt,
      stagedCount: await countStaged(tx, round.id),
      publishAt: input.publishAt,
      now: input.now,
    });

    await assertPublishable(tx, round);
    if (decision.kind === "SCHEDULE") {
      await tx.round.update({
        where: { id: round.id },
        data: { resultsPublishAt: decision.publishAt },
      });
      await audit(tx, {
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: RESULTS_SCHEDULED_ACTION,
        beforeData: { publishAt: round.resultsPublishAt?.toISOString() ?? null },
        targetType: ROUND_TARGET,
        targetId: round.id,
        afterData: {
          roundId: round.id,
          competitionId: round.competitionId,
          publishAt: decision.publishAt.toISOString(),
          ...(receipt && { receipt }),
        },
        correlationId: toAuditCorrelationId(input.correlationId),
        createdAt: input.now,
      });
      return { status: "SCHEDULED", roundId: round.id, publishAt: decision.publishAt };
    }

    const done = await publishLocked(tx, round, {
      actorId: input.actorId,
      actorRole: input.actorRole,
      trigger: "MANUAL",
      ...(receipt && { receipt }),
      correlationId: input.correlationId,
      now: input.now,
      audit,
    });
    return { status: "PUBLISHED", roundId: round.id, ...done };
  });
}

/**
 * Xác minh đúng lượt đặt lịch đang có hiệu lực. Không mượn quyền người tạo cuộc thi.
 */
async function schedulerOf(tx: Tx, round: LockedRound): Promise<string | null> {
  const scheduled = await tx.auditLog.findFirst({
    where: { action: RESULTS_SCHEDULED_ACTION, targetType: ROUND_TARGET, targetId: round.id },
    orderBy: { id: "desc" },
    select: { actorId: true, afterData: true },
  });
  const data = scheduled?.afterData;
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    data.publishAt !== round.resultsPublishAt?.toISOString()
  )
    return null;
  return scheduled?.actorId ?? null;
}

const CANCEL_REASONS = {
  SCHEDULER_FORBIDDEN: {
    status: "SCHEDULER_FORBIDDEN",
    action: "RESULTS_SCHEDULER_FORBIDDEN",
    body: "Người đặt lịch không còn quyền. Kết quả vẫn ở Dự thảo.",
  },
  NOTHING_STAGED: {
    status: "NOTHING_STAGED",
    action: RESULTS_DRAFT_MISSING_ACTION,
    body: "Kết quả dự thảo không còn khớp các đội của vòng. Hãy lưu lại trước khi hẹn lại.",
  },
  APPROVAL_INVALID: {
    status: "APPROVAL_INVALID",
    action: "RESULTS_APPROVAL_INVALID",
    body: "Xác nhận của Trưởng BGK không còn hiệu lực. Hãy trình lại dự thảo.",
  },
  SCORES_NOT_FINALIZED: {
    status: "SCORES_NOT_FINALIZED",
    action: RESULTS_SCORES_NOT_FINALIZED_ACTION,
    body: "Điểm của vòng chưa chốt hoặc đã đổi sau khi lưu dự thảo. Khóa lại điểm, lưu dự thảo rồi hẹn lại.",
  },
} as const;

export type DuePublishResult =
  | { readonly status: "PUBLISHED"; readonly publishedAt: Date; readonly resultCount: number }
  | {
      readonly status:
        | "ALREADY_PUBLISHED"
        | "NOT_SCHEDULED"
        | "NOTHING_STAGED"
        | "SCHEDULER_FORBIDDEN"
        | "SCORES_NOT_FINALIZED"
        | "APPROVAL_INVALID";
    }
  | { readonly status: "NOT_DUE"; readonly runAt: Date };

/**
 * Worker khi job hẹn giờ chạy. Idempotent và chịu được job cũ, đổi giờ, chạy lặp, hai tiến trình
 * đồng thời: đọc lại mọi thứ dưới khóa vòng. `NOT_DUE` kèm giờ mới để job tự dời.
 */
export async function publishDueRound(
  prisma: PrismaClient,
  input: { readonly roundId: string; readonly now: Date },
  deps: PublisherDeps = {},
): Promise<DuePublishResult> {
  const audit = deps.audit ?? appendAuditLog;
  return prisma.$transaction(async (tx) => {
    const round = await lockRound(tx, input.roundId);
    if (round === null) return { status: "NOT_SCHEDULED" };
    const decision = decideDuePublish({
      resultsPublishedAt: round.resultsPublishedAt,
      resultsPublishAt: round.resultsPublishAt,
      stagedCount: await countStaged(tx, round.id),
      now: input.now,
    });
    if (decision.kind === "NOT_DUE") return { status: "NOT_DUE", runAt: decision.runAt };
    if (decision.kind !== "PUBLISH" && decision.kind !== "NOTHING_STAGED")
      return { status: decision.kind };
    const actorId = await schedulerOf(tx, round);
    const authorized =
      actorId &&
      (await tx.organizerMember.findFirst({
        where: {
          userId: actorId,
          revokedAt: null,
          role: { in: ["LEAD", "COLLABORATOR"] },
          user: { accountStatus: "ACTIVE" },
          organizerUnit: { competitions: { some: { id: round.competitionId } } },
        },
        select: { userId: true },
      }));
    // Thiếu hoặc dư dự thảo lúc đến giờ (đội rút, bài đổi trạng thái) cũng hủy lịch như khi không còn
    // dự thảo: job không thử lại vô hạn và BTC được báo để lưu lại rồi hẹn lại.
    const empty = decision.kind === "NOTHING_STAGED" || !(await draftCoversRound(tx, round));
    // Điểm bị mở khóa hoặc đổi sau khi lưu dự thảo: cùng điều kiện với API-104, hủy lịch thay vì thử lại.
    const unfinalized = !empty && !(await scoresFinalized(tx, round));
    const invalidApproval = !empty && !unfinalized && !(await councilApproved(tx, round.id));
    if (!authorized || empty || unfinalized || invalidApproval) {
      const reason = !authorized
        ? CANCEL_REASONS.SCHEDULER_FORBIDDEN
        : empty
          ? CANCEL_REASONS.NOTHING_STAGED
          : unfinalized
            ? CANCEL_REASONS.SCORES_NOT_FINALIZED
            : CANCEL_REASONS.APPROVAL_INVALID;
      const { action } = reason;
      if (empty || unfinalized || invalidApproval)
        await tx.round.updateMany({
          where: { id: round.id, councilState: "APPROVED" },
          data: {
            councilState: "DRAFT",
            approvedDigest: null,
            approvedAt: null,
            councilVersion: { increment: 1 },
          },
        });
      await tx.round.update({ where: { id: round.id }, data: { resultsPublishAt: null } });
      const recipients = await tx.organizerMember.findMany({
        where: {
          revokedAt: null,
          role: "LEAD",
          user: { accountStatus: "ACTIVE" },
          organizerUnit: { competitions: { some: { id: round.competitionId } } },
        },
        select: { userId: true },
      });
      const correlationId = randomUUID();
      await audit(tx, {
        actorId,
        actorRole: SYSTEM_ROLE,
        action,
        targetType: ROUND_TARGET,
        targetId: round.id,
        correlationId,
        afterData: { roundId: round.id, competitionId: round.competitionId, publishAt: null },
        createdAt: input.now,
      });
      if (recipients.length) {
        await enqueueEvent(
          tx,
          buildNotifyEvent({
            aggregateType: "ROUND",
            aggregateId: round.id,
            dedupeKey: action + ":" + correlationId,
            type: action,
            eventGroup: "ROLE_EVENTS",
            recipientIds: recipients.map((r) => r.userId),
            title: "Đã hủy lịch công bố kết quả",
            body: reason.body,
          }),
        );
      }
      return { status: reason.status };
    }
    if (!actorId) throw new ApiError("CONFLICT");
    const done = await publishLocked(tx, round, {
      actorId,
      actorRole: SYSTEM_ROLE,
      trigger: "SCHEDULED",
      correlationId: randomUUID(),
      now: input.now,
      audit,
    });
    return { status: "PUBLISHED", ...done };
  });
}

export interface DueRound {
  readonly roundId: string;
  readonly publishAt: Date;
}

/** Vòng đã hẹn mà chưa công bố, giờ hẹn không muộn hơn `until`; dùng cho quét lịch và quét bù. */
export async function findScheduledRounds(
  db: Pick<PrismaClient, "round">,
  until: Date,
  limit: number,
): Promise<DueRound[]> {
  const rows = await db.round.findMany({
    where: { resultsPublishedAt: null, resultsPublishAt: { not: null, lte: until } },
    select: { id: true, resultsPublishAt: true },
    orderBy: [{ resultsPublishAt: "asc" }, { id: "asc" }],
    take: limit,
  });
  return rows.flatMap((row) =>
    row.resultsPublishAt === null ? [] : [{ roundId: row.id, publishAt: row.resultsPublishAt }],
  );
}
