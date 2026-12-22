import { ApiError, buildNotifyEvent, validateCouncilSelection } from "@ud-nexus/core";
import { enqueueEvent, toAuditCorrelationId, type Prisma } from "@ud-nexus/db";
import {
  councilApproved,
  councilSnapshot,
  eligibleChair,
  scoresFinalized,
} from "@ud-nexus/results-publisher";
import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { lockJudgingCompetition } from "@/lib/locks/judging-competition";
import type { readCouncilEndpoint, changeCouncilEndpoint } from "./results-endpoints";
import type { roundResultsDeps } from "./results-handlers";

type Tx = Prisma.TransactionClient;
type Deps = typeof roundResultsDeps;
const headers = { "cache-control": "private, no-store" };
const conflict = (hint: string) => new ApiError("CONFLICT", { hint });

export async function councilSummaryFor(tx: Tx, id: string) {
  const r = await tx.round.findUniqueOrThrow({
    where: { id },
    select: {
      competition: { select: { councilRequired: true } },
      competitionId: true,
      seq: true,
      councilState: true,
      councilVersion: true,
      chairId: true,
      councilReason: true,
      returnReason: true,
      resultsPublishAt: true,
      resultsPublishedAt: true,
    },
  });
  if (!r.competition.councilRequired) return undefined;
  return {
    state: r.councilState,
    version: r.councilVersion,
    chairId: r.chairId,
    reason: r.councilReason,
    returnReason: r.returnReason,
    publishedAt: r.resultsPublishedAt?.toISOString() ?? null,
    scheduledAt: r.resultsPublishAt?.toISOString() ?? null,
    final: !(await tx.round.findFirst({
      where: { competitionId: r.competitionId, seq: { gt: r.seq } },
      select: { id: true },
    })),
    valid:
      !!r.resultsPublishedAt ||
      (r.councilState === "APPROVED" &&
        (await councilApproved(tx, id)) &&
        (await scoresFinalized(tx, { id, competitionId: r.competitionId }))),
  };
}
async function scope(tx: Tx, id: string, userId: string, write = false) {
  const ref = await tx.round.findUnique({ where: { id }, select: { competitionId: true } });
  if (!ref) throw new ApiError("NOT_FOUND");
  const c = await lockJudgingCompetition(tx, ref.competitionId);
  const [member] = await tx.$queryRaw<
    { role: string }[]
  >`SELECT role FROM organizer_members WHERE organizer_unit_id=${c.organizerUnitId}::uuid AND user_id=${userId}::uuid AND revoked_at IS NULL AND role IN ('LEAD','COLLABORATOR') FOR SHARE`;
  await tx.$queryRaw`SELECT id FROM rounds WHERE id=${id}::uuid FOR UPDATE`;
  const r = await tx.round.findUniqueOrThrow({ where: { id } });
  if (!member && r.chairId !== userId) throw new ApiError("NOT_FOUND");
  const summary = await councilSummaryFor(tx, id);
  if (!summary) throw new ApiError("NOT_FOUND");
  const submissions = await tx.submission.findMany({
    where: {
      roundId: id,
      status: { in: ["SUBMITTED", "UNDER_REVIEW"] },
      team: { status: { not: "WITHDRAWN" } },
    },
    select: { teamId: true },
  });
  const teams = submissions.map((s) => s.teamId);
  const eligible = (judgeId: string) => eligibleChair(tx, c.id, judgeId, teams);
  if (!member && ((!write && r.councilState !== "PENDING_APPROVAL") || !(await eligible(userId))))
    throw new ApiError("NOT_FOUND");
  return { r, member, eligible, teams, summary };
}

export function createCouncilReader(deps: Deps): ApiHandler<typeof readCouncilEndpoint> {
  return async ({ request, params: { roundId: id } }) => {
    const db = deps.prisma();
    const {
      principal: { userId },
    } = await requirePrincipal(db, request, deps.now());
    return db.$transaction(async (tx) => {
      const { r, member, summary } = await scope(tx, id, userId);
      const { rows } = await councilSnapshot(tx, id);
      const candidates = member
        ? await tx.user.findMany({
            where: {
              accountStatus: "ACTIVE",
              id: { not: r.draftAuthorId ?? userId },
              acceptedInvitations: {
                some: {
                  competitionId: r.competitionId,
                  kind: "JUDGE",
                  status: "ACCEPTED",
                  coiDeclaredAt: { not: null },
                },
              },
            },
            select: { id: true, fullName: true },
            orderBy: { fullName: "asc" },
          })
        : [];
      const history = member
        ? await tx.auditLog.findMany({
            where: { targetId: id, targetType: "ROUND", action: { startsWith: "COUNCIL_" } },
            orderBy: { id: "desc" },
            select: { action: true, createdAt: true, reason: true, actorId: true },
          })
        : [];
      return Response.json(
        {
          ...summary,
          candidates: candidates.map((c) => ({ id: c.id, name: c.fullName })),
          history: history.map((h) => ({
            action: h.action,
            at: h.createdAt,
            reason: h.reason,
            actorId: h.actorId,
          })),
          rows: rows.map((x) => ({
            teamId: x.teamId,
            name: x.team.name,
            rank: x.internalRank,
            score: x.averageScore?.toNumber() ?? null,
            outcome: x.outcome,
            awardTitle: x.awardTitle,
            medal: x.medal,
            tieBreakNote: x.tieBreakNote,
            councilComment: x.councilComment,
            publicSummary: x.publicSummary,
          })),
        },
        { headers },
      );
    });
  };
}

export function createCouncilWriter(deps: Deps): ApiHandler<typeof changeCouncilEndpoint> {
  return async ({ request, params: { roundId: id }, body, correlationId }) => {
    const db = deps.prisma(),
      now = deps.now();
    const {
      principal: { userId },
    } = await requirePrincipal(db, request, now);
    return db.$transaction(async (tx) => {
      const { r, member, eligible, teams, summary } = await scope(tx, id, userId, true);
      const { action } = body;
      const review = action === "APPROVE" || action === "RETURN";
      if (review ? userId !== r.chairId || userId === r.draftAuthorId : !member)
        throw new ApiError("FORBIDDEN");
      if (
        body.version !== r.councilVersion ||
        r.status !== "JUDGING" ||
        r.resultsPublishedAt ||
        r.resultsPublishAt
      )
        throw conflict("Vòng đã đổi, đã hẹn giờ hoặc không còn trong giai đoạn xét duyệt.");
      const version = r.councilVersion + 1;
      const data: Prisma.RoundUncheckedUpdateInput = {
        councilVersion: version,
        approvedDigest: null,
        approvedAt: null,
        returnReason: null,
      };
      const pending = r.councilState === "PENDING_APPROVAL";
      if (review && !pending) throw conflict("Không có dự thảo chờ duyệt.");
      if (action === "ASSIGN") {
        if (body.chairId === r.draftAuthorId || !(await eligible(body.chairId)))
          throw conflict(
            "Chọn giám khảo độc lập, đủ điều kiện với mọi đội và khác người lập dự thảo.",
          );
        data.chairId = body.chairId;
        data.councilState = "DRAFT";
      } else if (action === "WITHDRAW") {
        if (!pending && r.councilState !== "APPROVED")
          throw conflict("Không có dự thảo cần thu hồi.");
        data.councilState = "DRAFT";
      } else {
        if (
          !r.chairId ||
          !r.draftAuthorId ||
          r.chairId === r.draftAuthorId ||
          !(await eligible(r.chairId))
        )
          throw conflict("Cần Trưởng BGK hợp lệ và dự thảo độc lập.");
        if (action === "RETURN") {
          data.councilState = "RETURNED";
          data.returnReason = body.reason;
        } else {
          if (action === "SUBMIT" && r.councilState !== "DRAFT")
            throw conflict("Chỉ trình bản dự thảo đã lưu.");
          if (!(await scoresFinalized(tx, r))) throw new ApiError("SCORES_NOT_FINALIZED");
          const { rows, digest } = await councilSnapshot(tx, id);
          const selected = new Set(rows.map((row) => row.teamId));
          if (!rows.length || rows.length !== teams.length || teams.some((t) => !selected.has(t)))
            throw conflict("Danh sách đội đã đổi.");
          validateCouncilSelection(
            rows.map((x) => ({
              teamId: x.teamId,
              rank: x.internalRank!,
              outcome: x.outcome,
              medal: x.medal,
            })),
            summary.final,
            r.councilReason,
          );
          if (action === "SUBMIT") {
            data.councilState = "PENDING_APPROVAL";
            data.approvedDigest = digest;
            await enqueueEvent(
              tx,
              buildNotifyEvent({
                aggregateType: "ROUND",
                aggregateId: id,
                dedupeKey: "COUNCIL_SUBMIT:" + id + ":" + version,
                type: "COUNCIL_SUBMIT",
                eventGroup: "ROLE_EVENTS",
                recipientIds: [r.chairId],
                title: "Dự thảo chờ Trưởng BGK xét duyệt",
                body: r.name,
                linkPath: "/judge/rounds/" + id + "/council",
              }),
            );
          } else {
            if (digest !== r.approvedDigest) throw conflict("Nội dung đã đổi. BTC cần trình lại.");
            data.councilState = "APPROVED";
            data.approvedAt = now;
            data.approvedDigest = digest;
          }
        }
      }
      const updated = await tx.round.update({ where: { id }, data });
      await deps.audit(tx, {
        actorId: userId,
        actorRole: review ? "JUDGE" : member!.role,
        action: "COUNCIL_" + action,
        targetType: "ROUND",
        targetId: id,
        reason: updated.returnReason,
        beforeData: { version: r.councilVersion, chairId: r.chairId, state: r.councilState },
        afterData: {
          version,
          chairId: updated.chairId,
          state: updated.councilState,
          digest: updated.approvedDigest,
        },
        createdAt: now,
        correlationId: toAuditCorrelationId(correlationId),
      });
      return Response.json({ version, state: updated.councilState }, { headers });
    });
  };
}
