import { randomUUID } from "node:crypto";
import {
  ApiError,
  assertAccess,
  buildNotifyEvent,
  compareJudgeConflictDeclarations,
  type Principal,
} from "@ud-nexus/core";
import {
  appendAuditLog,
  enqueueEvent,
  toAuditCorrelationId,
  type PrismaClient,
} from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { requirePrincipal } from "@/lib/auth/guard";

import type { getJudgeConflictsEndpoint, putJudgeConflictsEndpoint } from "./conflicts-endpoints";
import { lockJudgingCompetition } from "@/lib/locks/judging-competition";

export type JudgePrincipalReader = (
  prisma: PrismaClient,
  request: Request,
  now: Date,
) => Promise<Principal>;

export interface GetJudgeConflictsDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly principal: JudgePrincipalReader;
}

export const getJudgeConflictsDeps: GetJudgeConflictsDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  principal: async (prisma, request, now) =>
    (await requirePrincipal(prisma, request, now)).principal,
};

export function createGetJudgeConflictsHandler(
  deps: GetJudgeConflictsDeps,
): ApiHandler<typeof getJudgeConflictsEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const principal = await deps.principal(prisma, request, deps.now());
    const competition = await prisma.competition.findUnique({
      where: { id: params.competitionId },
      select: { id: true, organizerUnitId: true },
    });
    if (competition === null) throw new ApiError("NOT_FOUND");

    assertAccess(principal, {
      scope: "competition",
      competition,
      roles: ["JUDGE"],
    });

    const [conflicts, teams] = await Promise.all([
      prisma.judgeConflict.findMany({
        where: { competitionId: competition.id, judgeId: principal.userId },
        orderBy: [{ declaredAt: "asc" }, { id: "asc" }],
        select: { teamId: true, faculty: true, kind: true, reason: true },
      }),
      prisma.team.findMany({
        where: { competitionId: competition.id },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, name: true },
      }),
    ]);

    return Response.json(
      {
        conflicts,
        teams: teams.map((team) => ({ teamId: team.id, name: team.name })),
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  };
}

export function createPutJudgeConflictsHandler(
  deps: GetJudgeConflictsDeps,
): ApiHandler<typeof putJudgeConflictsEndpoint> {
  return async ({ params, request, body, correlationId }) => {
    const prisma = deps.prisma();
    const principal = await deps.principal(prisma, request, deps.now());
    const result = await prisma.$transaction(
      async (tx) => {
        const competition = await lockJudgingCompetition(tx, params.competitionId);
        assertAccess(principal, { scope: "competition", competition, roles: ["JUDGE"] });
        // Recheck the grant after the lock, not the potentially stale request principal.
        const invitation = await tx.invitation.findFirst({
          where: {
            kind: "JUDGE",
            competitionId: competition.id,
            status: "ACCEPTED",
            acceptedById: principal.userId,
          },
          select: { id: true, coiDeclaredAt: true, facultyReviewVersion: true },
        });
        if (!invitation) throw new ApiError("NOT_FOUND");
        const teams = await tx.team.findMany({
          where: { competitionId: competition.id },
          orderBy: [{ name: "asc" }, { id: "asc" }],
          select: { id: true, name: true },
        });
        const validTeamIds = new Set(teams.map((team) => team.id));
        const conflictScope = { competitionId: competition.id, judgeId: principal.userId };
        // Compare persisted state only AFTER taking the competition lock; concurrent
        // retries cannot both observe the same previous declaration.
        const previous = await tx.judgeConflict.findMany({
          where: conflictScope,
          select: { teamId: true, faculty: true, kind: true, reason: true },
        });
        const { conflicts, changed, facultyReviewChanged } = compareJudgeConflictDeclarations(
          previous,
          body.conflicts,
        );
        const hasFacultyDeclaration = conflicts.some((conflict) => conflict.faculty !== null);
        const nextFacultyReviewVersion = hasFacultyDeclaration
          ? facultyReviewChanged || invitation.facultyReviewVersion === null
            ? randomUUID()
            : invitation.facultyReviewVersion
          : null;
        const teamIds = [
          ...new Set(conflicts.flatMap((conflict) => (conflict.teamId ? [conflict.teamId] : []))),
        ];
        if (teamIds.some((id) => !validTeamIds.has(id))) throw new ApiError("VALIDATION_ERROR");

        const now = deps.now();
        if (changed) {
          await tx.judgeConflict.deleteMany({ where: conflictScope });
          if (conflicts.length > 0) {
            await tx.judgeConflict.createMany({
              data: conflicts.map((conflict) => ({
                ...conflict,
                ...conflictScope,
                declaredAt: now,
              })),
            });
          }
        }
        if (
          changed ||
          invitation.coiDeclaredAt === null ||
          invitation.facultyReviewVersion !== nextFacultyReviewVersion
        ) {
          await tx.invitation.update({
            where: { id: invitation.id },
            data: {
              ...(changed || invitation.coiDeclaredAt === null ? { coiDeclaredAt: now } : {}),
              facultyReviewVersion: nextFacultyReviewVersion,
            },
          });
        }
        // Even an unchanged declaration may remove an assignment newly created since
        // the last PUT; do not skip this check when suppressing duplicate notifications.
        const affectedAssignments =
          teamIds.length === 0
            ? []
            : await tx.judgeAssignment.findMany({
                where: {
                  competitionId: competition.id,
                  judgeId: principal.userId,
                  status: { in: ["ASSIGNED", "IN_PROGRESS"] },
                  submission: { teamId: { in: teamIds } },
                },
                orderBy: { id: "asc" },
                select: { id: true, status: true },
              });
        if (affectedAssignments.length > 0) {
          await tx.judgeAssignment.updateMany({
            where: { id: { in: affectedAssignments.map((assignment) => assignment.id) } },
            data: { status: "REPLACED" },
          });
          for (const assignment of affectedAssignments) {
            await appendAuditLog(tx, {
              actorId: principal.userId,
              actorRole: "JUDGE",
              action: "JUDGE_ASSIGNMENT_COI_REPLACED",
              targetType: "JUDGE_ASSIGNMENT",
              targetId: assignment.id,
              reason: "Giám khảo khai báo COI với đội.",
              beforeData: { status: assignment.status },
              afterData: { status: "REPLACED", competitionId: competition.id },
              correlationId: toAuditCorrelationId(correlationId),
            });
          }
        }
        const removed = { count: affectedAssignments.length };

        // Faculty is free text in the current schema: no authoritative team/member faculty
        // exists. Flag these declarations to BTC rather than inventing a matching rule.
        if (removed.count > 0 || facultyReviewChanged) {
          const { title } = await tx.competition.findUniqueOrThrow({
            where: { id: competition.id },
            select: { title: true },
          });
          const members = await tx.organizerMember.findMany({
            where: { organizerUnitId: competition.organizerUnitId, revokedAt: null },
            select: { userId: true },
          });
          const recipientIds = [...new Set(members.map((member) => member.userId))];
          const declarationId = randomUUID();
          for (let offset = 0; offset < recipientIds.length; offset += 1000) {
            await enqueueEvent(
              tx,
              buildNotifyEvent({
                aggregateType: "INVITATION",
                aggregateId: invitation.id,
                dedupeKey: `judge-coi:${declarationId}:${offset}`,
                type: "JUDGE_COI_DECLARED",
                eventGroup: "ROLE_EVENTS",
                recipientIds: recipientIds.slice(offset, offset + 1000),
                title: "Giám khảo cập nhật xung đột lợi ích",
                body: `Cuộc thi "${title}" (${competition.id}): vui lòng kiểm tra hội đồng chấm và phân công bị ảnh hưởng.`,
                linkPath: `/organizer/competitions/${competition.id}/judges`,
              }),
            );
          }
        }
        return { conflicts, teams: teams.map((team) => ({ teamId: team.id, name: team.name })) };
      },
      { isolationLevel: "ReadCommitted" },
    );
    return Response.json(result, { headers: { "cache-control": "private, no-store" } });
  };
}
