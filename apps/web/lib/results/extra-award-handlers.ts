// Giải phụ trao thêm sau khi công bố (API-230 đến API-232). Kết quả chính giữ nguyên (QT10).
import {
  ApiError,
  ORGANIZER_MEMBER_ROLES,
  assertAccess,
  assertUnitNotSuspended,
  buildExtraAwardGrantedEvent,
  type Principal,
} from "@ud-nexus/core";
import {
  appendAuditLog,
  enqueueEvent,
  toAuditCorrelationId,
  type Prisma,
  type PrismaClient,
} from "@ud-nexus/db";
import { findRoundScope, membersAtPublication } from "@ud-nexus/results-publisher";

import { lockCompetitionForOrganizer } from "@/lib/access/competition-organizer";
import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";

import {
  MAX_EXTRA_AWARDS_PER_ROUND,
  type createExtraAwardEndpoint,
  type deleteExtraAwardEndpoint,
  type listExtraAwardsEndpoint,
} from "./extra-award-endpoints";

export interface ExtraAwardDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

/** Giải hiện công khai ngay nên cần quyền như khi công bố kết quả (API-104). */
const GRANT_ROLES = ["LEAD"] as const;

export function createListExtraAwardsHandler(
  deps: ExtraAwardDeps,
): ApiHandler<typeof listExtraAwardsEndpoint> {
  return async ({ request, params: { roundId } }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const scope = await findRoundScope(prisma, roundId);
    if (scope === null) throw new ApiError("NOT_FOUND");
    assertAccess(principal, {
      scope: "competitionOrganizer",
      competition: { id: scope.competitionId, organizerUnitId: scope.organizerUnitId },
      roles: ORGANIZER_MEMBER_ROLES,
    });
    const results = await prisma.competitionResult.findMany({
      where: { roundId, status: "PUBLISHED" },
      select: {
        id: true,
        team: { select: { name: true } },
        extraAwards: { select: { id: true, title: true, createdAt: true } },
      },
    });
    const items = results
      .flatMap(({ team, extraAwards }) =>
        extraAwards.map((award) => ({ ...award, teamName: team.name })),
      )
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(({ id, title, teamName }) => ({ awardId: id, title, teamName }));
    const teams = results
      .map(({ id, team }) => ({ resultId: id, teamName: team.name }))
      .sort((a, b) => a.teamName.localeCompare(b.teamName, "vi"));
    return Response.json({ items, teams }, { headers: { "Cache-Control": "private, no-store" } });
  };
}

/** Khóa cuộc thi rồi kiểm Chủ trì, đơn vị và trạng thái lưu trữ. */
async function lockForGrant(
  tx: Prisma.TransactionClient,
  principal: Principal,
  competitionId: string,
) {
  const { role, unitSuspendedAt } = await lockCompetitionForOrganizer(
    tx,
    principal,
    competitionId,
    GRANT_ROLES,
  );
  assertUnitNotSuspended(unitSuspendedAt);
  const competition = await tx.competition.findUniqueOrThrow({
    where: { id: competitionId },
    select: { status: true, title: true },
  });
  if (competition.status === "ARCHIVED") {
    throw new ApiError("CONFLICT", {
      message: "Cuộc thi đã lưu trữ nên không đổi được giải phụ.",
    });
  }
  return { role, title: competition.title };
}

export function createCreateExtraAwardHandler(
  deps: ExtraAwardDeps,
): ApiHandler<typeof createExtraAwardEndpoint> {
  return async ({ request, params: { roundId }, body: { resultId, title }, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const saved = await prisma.$transaction(async (tx) => {
      const scope = await findRoundScope(tx, roundId);
      if (scope === null) throw new ApiError("NOT_FOUND");
      const competition = await lockForGrant(tx, principal, scope.competitionId);
      const result = await tx.competitionResult.findFirst({
        where: { id: resultId, roundId },
        select: {
          publishedAt: true,
          teamId: true,
          team: { select: { name: true } },
          extraAwards: { select: { title: true } },
        },
      });
      if (result === null) throw new ApiError("NOT_FOUND");
      if (result.publishedAt === null) {
        throw new ApiError("CONFLICT", { message: "Công bố kết quả rồi mới trao được giải phụ." });
      }
      const key = title.toLocaleLowerCase("vi");
      if (result.extraAwards.some((award) => award.title.toLocaleLowerCase("vi") === key)) {
        throw new ApiError("CONFLICT", { message: "Đội này đã nhận giải cùng tên." });
      }
      const count = await tx.extraAward.count({ where: { result: { roundId } } });
      if (count >= MAX_EXTRA_AWARDS_PER_ROUND) {
        throw new ApiError("CONFLICT", {
          message: `Mỗi vòng có tối đa ${MAX_EXTRA_AWARDS_PER_ROUND} giải phụ.`,
        });
      }

      const award = await tx.extraAward.create({
        data: { resultId, title, createdAt: deps.now() },
        select: { id: true },
      });
      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: competition.role,
        action: "EXTRA_AWARD_GRANTED",
        targetType: "COMPETITION_RESULT",
        targetId: resultId,
        afterData: { awardId: award.id, title },
        correlationId: toAuditCorrelationId(correlationId),
      });
      const members = await membersAtPublication(
        tx,
        scope.competitionId,
        [result.teamId],
        result.publishedAt,
      );
      if (members.length > 0) {
        await enqueueEvent(
          tx,
          buildExtraAwardGrantedEvent({
            awardId: award.id,
            teamId: result.teamId,
            teamName: result.team.name,
            awardTitle: title,
            competitionTitle: competition.title,
            recipientIds: members.map(({ userId }) => userId),
          }),
        );
      }
      return { awardId: award.id, title, teamName: result.team.name };
    });
    return Response.json(saved, { status: 201 });
  };
}

export function createDeleteExtraAwardHandler(
  deps: ExtraAwardDeps,
): ApiHandler<typeof deleteExtraAwardEndpoint> {
  return async ({ request, params: { roundId, awardId }, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    await prisma.$transaction(async (tx) => {
      const scope = await findRoundScope(tx, roundId);
      if (scope === null) throw new ApiError("NOT_FOUND");
      const { role } = await lockForGrant(tx, principal, scope.competitionId);
      const award = await tx.extraAward.findFirst({
        where: { id: awardId, result: { roundId } },
        select: { title: true, resultId: true },
      });
      if (award === null) throw new ApiError("NOT_FOUND");
      await tx.extraAward.delete({ where: { id: awardId } });
      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: role,
        action: "EXTRA_AWARD_REMOVED",
        targetType: "COMPETITION_RESULT",
        targetId: award.resultId,
        beforeData: { awardId, title: award.title },
        correlationId: toAuditCorrelationId(correlationId),
      });
    });
    return new Response(null, { status: 204 });
  };
}
