import { ApiError, assertAccess, pageMeta, toSkipTake } from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";
import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import type { createOrganizerCompetitionEndpoint, listOrganizerCompetitionsEndpoint, updateOrganizerCompetitionEndpoint } from "./endpoints";
import type { CompetitionDraft } from "./schema";

type Deps = { prisma: () => PrismaClient; now: () => Date };
const select = { id: true, organizerUnitId: true, slug: true, title: true, template: true, status: true, createdAt: true } as const satisfies Prisma.CompetitionSelect;
const serialize = (item: { id: string; organizerUnitId: string; slug: string; title: string; template: string; status: string; createdAt: Date }) => ({ id: item.id, unitId: item.organizerUnitId, slug: item.slug, title: item.title, template: item.template, status: item.status, createdAt: item.createdAt.toISOString() });

async function assertUnitAccess(prisma: PrismaClient, request: Request, now: Date, unitId: string, approved = false) {
  const { principal, session } = await requirePrincipal(prisma, request, now);
  const unit = await prisma.organizerUnit.findUnique({ where: { id: unitId }, select: { id: true, status: true } });
  if (!unit) throw new ApiError("NOT_FOUND");
  assertAccess(principal, { scope: "organizerUnit", organizerUnitId: unitId, roles: ["LEAD", "COLLABORATOR"] });
  if (approved && unit.status !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");
  return { principal, session };
}

export function createListOrganizerCompetitionsHandler(deps: Deps): ApiHandler<typeof listOrganizerCompetitionsEndpoint> {
  return async ({ request, query }) => {
    const prisma = deps.prisma();
    await assertUnitAccess(prisma, request, deps.now(), query.unitId);
    const where = { organizerUnitId: query.unitId, ...(query.status ? { status: query.status } : {}) };
    const [rows, total] = await prisma.$transaction([
      prisma.competition.findMany({ where, select, ...toSkipTake(query), orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
      prisma.competition.count({ where }),
    ]);
    return Response.json({ data: rows.map(serialize), meta: pageMeta(query, total) });
  };
}

function saveData(body: CompetitionDraft) {
  return {
    organizerUnitId: body.unitId,
    template: body.template,
    title: body.title,
    slug: body.slug,
    field: body.field,
    registrationDeadline: new Date(body.registrationDeadline),
    minTeamSize: body.teamSizeMin,
    maxTeamSize: body.teamSizeMax,
    minUniversities: body.minUniversities,
    dropPrompt: body.dropPrompt,
    dropPromptQuestions: body.dropQuestions,
  };
}

function addDropSchedule(startsAt: readonly { startsAt: string }[]) {
  return startsAt.flatMap(({ startsAt: value }) => {
    const start = new Date(value);
    return [
      { startsAt: start, batch: 0, isTrial: false, status: "SCHEDULED", promptSnapshot: "" },
      { startsAt: new Date(start.getTime() + 5 * 60_000), batch: 1, isTrial: false, status: "SCHEDULED", promptSnapshot: "" },
    ];
  });
}

export function createCreateOrganizerCompetitionHandler(deps: Deps): ApiHandler<typeof createOrganizerCompetitionEndpoint> {
  return async ({ request, body }) => {
    const draft: CompetitionDraft = body;
    const prisma = deps.prisma();
    const { session } = await assertUnitAccess(prisma, request, deps.now(), draft.unitId, true);
    try {
      const row = await prisma.$transaction(async (tx) => tx.competition.create({
        data: {
          ...saveData(draft),
          createdById: session.user.id,
          rounds: { create: draft.rounds.map((round, index) => ({ seq: index + 1, name: round.name, opensAt: new Date(round.opensAt), submissionDeadline: new Date(round.deadlineAt), judgingDeadline: new Date(round.judgingDeadlineAt) })) },
          rubricCriteria: { create: draft.rubric.map((item, index) => ({ name: item.name, description: item.description || null, tieBreakPriority: item.priority, displayOrder: index + 1 })) },
          dropSessions: { create: addDropSchedule(draft.dropSchedule).map((session) => ({ ...session, promptSnapshot: draft.dropPrompt })) },
        }, select,
      }));
      return Response.json(serialize(row), { status: 201 });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new ApiError("CONFLICT", { hint: "Đường dẫn ngắn đã được sử dụng. Hãy chọn một đường dẫn khác." });
      throw new ApiError("INTERNAL_ERROR");
    }
  };
}

export function createUpdateOrganizerCompetitionHandler(deps: Deps): ApiHandler<typeof updateOrganizerCompetitionEndpoint> {
  return async ({ request, params, body }) => {
    const draft: CompetitionDraft = body;
    const prisma = deps.prisma();
    const current = await prisma.competition.findUnique({ where: { id: params.competitionId }, select: { id: true, organizerUnitId: true, status: true } });
    if (!current) throw new ApiError("NOT_FOUND");
    await assertUnitAccess(prisma, request, deps.now(), current.organizerUnitId);
    if (draft.unitId !== current.organizerUnitId) throw new ApiError("VALIDATION_ERROR", { hint: "Không thể chuyển cuộc thi sang đơn vị khác." });
    try {
      const row = await prisma.$transaction(async (tx) => {
        const rounds = await tx.round.findMany({ where: { competitionId: current.id }, select: { id: true, seq: true, name: true, opensAt: true, submissionDeadline: true, judgingDeadline: true } });
        const sameRounds = rounds.length === draft.rounds.length && draft.rounds.every((round, index) => {
          const existing = rounds.find((item) => item.seq === index + 1);
          return existing?.name === round.name && existing.opensAt.toISOString() === round.opensAt && existing.submissionDeadline.toISOString() === round.deadlineAt && existing.judgingDeadline?.toISOString() === round.judgingDeadlineAt;
        });
        let preserveRounds = false;
        if (rounds.length) {
          const roundIds = rounds.map((round) => round.id);
          const [submissions, results] = await Promise.all([
            tx.submission.count({ where: { roundId: { in: roundIds } } }),
            tx.competitionResult.count({ where: { roundId: { in: roundIds } } }),
          ]);
          if (submissions > 0 || results > 0) {
            if (!sameRounds) throw new ApiError("CONFLICT", { hint: "Không thể thay đổi cấu hình vòng khi đã có bài nộp hoặc kết quả." });
            preserveRounds = true;
          }
        }
        const criteria = await tx.rubricCriterion.findMany({ where: { competitionId: current.id }, select: { id: true, name: true, description: true, tieBreakPriority: true, displayOrder: true } });
        const sameRubric = criteria.length === draft.rubric.length && draft.rubric.every((item, index) => {
          const existing = criteria.find((criterion) => criterion.tieBreakPriority === item.priority);
          return existing?.name === item.name && existing.description === (item.description || null) && existing.displayOrder === index + 1;
        });
        let preserveRubric = false;
        if (criteria.length) {
          const scoreItems = await tx.scoreItem.count({ where: { criterionId: { in: criteria.map((criterion) => criterion.id) } } });
          if (scoreItems > 0) {
            if (!sameRubric) throw new ApiError("CONFLICT", { hint: "Không thể thay đổi tiêu chí khi đã có điểm." });
            preserveRubric = true;
          }
        }
        const desiredSessions = addDropSchedule(draft.dropSchedule).map((session) => ({ ...session, promptSnapshot: draft.dropPrompt }));
        const sessions = await tx.dropSession.findMany({ where: { competitionId: current.id, isTrial: false }, select: { startsAt: true, batch: true, status: true } });
        const immutableSessions = sessions.filter((session) => session.status !== "SCHEDULED");
        const desiredKeys = new Set(desiredSessions.map(({ startsAt, batch }) => `${startsAt.toISOString()}:${batch}`));
        if (immutableSessions.some(({ startsAt, batch }) => !desiredKeys.has(`${startsAt.toISOString()}:${batch}`))) {
          throw new ApiError("CONFLICT", { hint: "Lịch có phiên đã bắt đầu, không thể sửa hoặc xóa phiên đó." });
        }
        if (!preserveRounds) await tx.round.deleteMany({ where: { competitionId: current.id } });
        if (!preserveRubric) await tx.rubricCriterion.deleteMany({ where: { competitionId: current.id } });
        await tx.dropSession.deleteMany({ where: { competitionId: current.id, isTrial: false, status: "SCHEDULED" } });
        const immutableKeys = new Set(immutableSessions.map(({ startsAt, batch }) => `${startsAt.toISOString()}:${batch}`));
        const sessionsToCreate = desiredSessions.filter(({ startsAt, batch }) => !immutableKeys.has(`${startsAt.toISOString()}:${batch}`));
        return tx.competition.update({ where: { id: current.id }, data: {
          ...saveData(draft),
          ...(preserveRounds ? {} : { rounds: { create: draft.rounds.map((round, index) => ({ seq: index + 1, name: round.name, opensAt: new Date(round.opensAt), submissionDeadline: new Date(round.deadlineAt), judgingDeadline: new Date(round.judgingDeadlineAt) })) } }),
          ...(preserveRubric ? {} : { rubricCriteria: { create: draft.rubric.map((item, index) => ({ name: item.name, description: item.description || null, tieBreakPriority: item.priority, displayOrder: index + 1 })) } }),
          dropSessions: { create: sessionsToCreate },
        }, select });
      });
      return Response.json(serialize(row));
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new ApiError("CONFLICT", { hint: "Đường dẫn ngắn hoặc thứ tự tiêu chí đã bị trùng." });
      throw new ApiError("INTERNAL_ERROR");
    }
  };
}
