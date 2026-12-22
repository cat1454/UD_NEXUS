import {
  ApiError,
  assertAccess,
  hasMinimumEligibleJudges,
  officialLinkCheckSchema,
  officialLinksManifestSchema,
  ORGANIZER_MEMBER_ROLES,
  transitionCompetition,
  transitionRound,
  type JudgeEligibilityAssignment,
  type Principal,
} from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { lockJudgingCompetition } from "@/lib/locks/judging-competition";
import { loadJudgeEligibilityForTeam } from "@/lib/judging/eligibility-data";
import { lockTeamForUpdate } from "@/lib/locks/team";
import { enqueueSubmissionLinkRecheck } from "@/lib/submissions/link-recheck";
import { lockSubmissionForUpdate } from "@/lib/locks/submission";
import type { deleteOrganizerRoundEndpoint, updateOrganizerRoundStatusEndpoint } from "./endpoints";

export interface OrganizerRoundsDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

function principalWithCurrentUnitRole(
  principal: Principal,
  unitId: string,
  role: string | null,
): Principal {
  const activeRole = ORGANIZER_MEMBER_ROLES.find((candidate) => candidate === role);
  return {
    ...principal,
    grants: {
      ...principal.grants,
      organizerUnits: [
        ...principal.grants.organizerUnits.filter((grant) => grant.organizerUnitId !== unitId),
        ...(activeRole === undefined ? [] : [{ organizerUnitId: unitId, role: activeRole }]),
      ],
    },
  };
}

export function createDeleteOrganizerRoundHandler(
  deps: OrganizerRoundsDeps,
): ApiHandler<typeof deleteOrganizerRoundEndpoint> {
  return async ({ request, params, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());

    await prisma.$transaction(async (tx) => {
      const scope = await tx.round.findUnique({
        where: { id: params.roundId },
        select: { competitionId: true },
      });
      if (scope === null) throw new ApiError("NOT_FOUND");

      // All competition-scoped writes use competition -> unit/member -> child rows.
      const competition = await lockJudgingCompetition(tx, scope.competitionId);
      await tx.$queryRaw`
        SELECT id FROM organizer_units WHERE id = ${competition.organizerUnitId}::uuid FOR UPDATE
      `;
      await tx.$queryRaw`
        SELECT user_id FROM organizer_members
        WHERE organizer_unit_id = ${competition.organizerUnitId}::uuid
          AND user_id = ${principal.userId}::uuid
        FOR UPDATE
      `;
      const membership = await tx.organizerMember.findUnique({
        where: {
          organizerUnitId_userId: {
            organizerUnitId: competition.organizerUnitId,
            userId: principal.userId,
          },
        },
        select: { role: true, revokedAt: true },
      });
      const currentRole = membership?.revokedAt === null ? membership.role : null;
      assertAccess(
        principalWithCurrentUnitRole(principal, competition.organizerUnitId, currentRole),
        {
          scope: "organizerUnit",
          organizerUnitId: competition.organizerUnitId,
          roles: ["LEAD"],
        },
      );

      const lockedRound = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM rounds
        WHERE id = ${params.roundId}::uuid
          AND competition_id = ${competition.id}::uuid
        FOR UPDATE
      `;
      if (lockedRound.length !== 1) throw new ApiError("NOT_FOUND");

      const round = await tx.round.findUniqueOrThrow({
        where: { id: params.roundId },
        select: {
          competitionId: true,
          seq: true,
          status: true,
          mentoringEnabled: true,
          mentorSessionsPerTeam: true,
          _count: {
            select: {
              submissions: true,
              judgeAssignments: true,
              competitionResults: true,
            },
          },
        },
      });
      if (
        round.mentoringEnabled ||
        round.mentorSessionsPerTeam !== null ||
        round._count.submissions > 0 ||
        round._count.judgeAssignments > 0 ||
        round._count.competitionResults > 0
      ) {
        throw new ApiError("RESOURCE_IN_USE");
      }
      if (round.status !== "UPCOMING") throw new ApiError("CONFLICT");

      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: currentRole,
        action: "ROUND_DELETED",
        targetType: "ROUND",
        targetId: params.roundId,
        beforeData: { competitionId: round.competitionId, seq: round.seq },
        afterData: { deleted: true },
        correlationId: toAuditCorrelationId(correlationId),
      });
      try {
        await tx.round.delete({ where: { id: params.roundId } });
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "P2003"
        ) {
          throw new ApiError("RESOURCE_IN_USE");
        }
        throw error;
      }

      // Keep seq contiguous: first-round access and previous-round eligibility use seq.
      // Updating in ascending order avoids the unique (competitionId, seq) collision.
      const followingRounds = await tx.round.findMany({
        where: { competitionId: round.competitionId, seq: { gt: round.seq } },
        orderBy: { seq: "asc" },
        select: { id: true, seq: true },
      });
      for (const following of followingRounds) {
        await tx.round.update({
          where: { id: following.id },
          data: { seq: following.seq - 1 },
        });
      }
    });

    return new Response(null, { status: 204 });
  };
}

export function createUpdateOrganizerRoundStatusHandler(
  deps: OrganizerRoundsDeps,
): ApiHandler<typeof updateOrganizerRoundStatusEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const updated = await prisma.$transaction(
      async (tx) => {
        const scope = await tx.round.findUnique({
          where: { id: params.roundId },
          select: { competitionId: true },
        });
        if (scope === null) throw new ApiError("NOT_FOUND");

        const competition = await lockJudgingCompetition(tx, scope.competitionId);
        await tx.$queryRaw`
          SELECT id FROM organizer_units WHERE id = ${competition.organizerUnitId}::uuid FOR UPDATE
        `;
        await tx.$queryRaw`
          SELECT user_id FROM organizer_members
          WHERE organizer_unit_id = ${competition.organizerUnitId}::uuid
            AND user_id = ${principal.userId}::uuid
          FOR UPDATE
        `;
        const membership = await tx.organizerMember.findUnique({
          where: {
            organizerUnitId_userId: {
              organizerUnitId: competition.organizerUnitId,
              userId: principal.userId,
            },
          },
          select: { role: true, revokedAt: true },
        });
        const role = membership?.revokedAt === null ? membership.role : null;
        assertAccess(principalWithCurrentUnitRole(principal, competition.organizerUnitId, role), {
          scope: "organizerUnit",
          organizerUnitId: competition.organizerUnitId,
          roles: ["LEAD", "COLLABORATOR"],
        });

        const roundRows = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM rounds
          WHERE id = ${params.roundId}::uuid
            AND competition_id = ${competition.id}::uuid
          FOR UPDATE
        `;
        if (roundRows.length !== 1) throw new ApiError("NOT_FOUND");
        const round = await tx.round.findUniqueOrThrow({
          where: { id: params.roundId },
          select: {
            id: true,
            competitionId: true,
            seq: true,
            status: true,
            opensAt: true,
            submissionDeadline: true,
            resultsPublishedAt: true,
          },
        });
        const currentCompetition = await tx.competition.findUniqueOrThrow({
          where: { id: competition.id },
          select: { status: true },
        });
        const now = deps.now();

        if (body.status === "OPEN") {
          if (currentCompetition.status !== "PUBLISHED" || round.opensAt > now) {
            throw new ApiError("CONFLICT");
          }
          if (round.seq > 1) {
            const previousRound = await tx.round.findUnique({
              where: { competitionId_seq: { competitionId: competition.id, seq: round.seq - 1 } },
              select: { id: true, status: true, resultsPublishedAt: true },
            });
            const advancedResults = previousRound
              ? await tx.competitionResult.count({
                  where: {
                    roundId: previousRound.id,
                    competitionId: competition.id,
                    status: "PUBLISHED",
                    outcome: "ADVANCED",
                  },
                })
              : 0;
            if (
              !previousRound ||
              previousRound.status !== "DONE" ||
              previousRound.resultsPublishedAt === null ||
              advancedResults === 0
            ) {
              throw new ApiError("CONFLICT");
            }
          }
        } else if (body.status === "CLOSED") {
          // The owner confirmed that manual early close is not allowed.
          if (now < round.submissionDeadline) throw new ApiError("CONFLICT");
          const submissions = await tx.submission.findMany({
            where: { roundId: round.id, status: "SUBMITTED" },
            orderBy: [{ id: "asc" }],
            select: { id: true, submittedVersionNo: true },
          });
          for (const submission of submissions) {
            if (submission.submittedVersionNo === null) throw new ApiError("CONFLICT");
            await enqueueSubmissionLinkRecheck(
              tx,
              submission.id,
              submission.submittedVersionNo,
              correlationId,
            );
          }
        } else if (body.status === "JUDGING") {
          if (!(
            currentCompetition.status === "PUBLISHED" || currentCompetition.status === "JUDGING"
          )) {
            throw new ApiError("CONFLICT");
          }
          const submissions = await tx.submission.findMany({
            where: {
              roundId: round.id,
              status: { in: ["SUBMITTED", "LINK_FIX_REQUIRED"] },
            },
            orderBy: [{ teamId: "asc" }, { id: "asc" }],
            select: { id: true, teamId: true },
          });
          let lockedTeamId: string | null = null;
          for (const item of submissions) {
            if (item.teamId !== lockedTeamId) {
              await lockTeamForUpdate(tx, item.teamId);
              await tx.$queryRaw`SELECT id FROM teams WHERE id = ${item.teamId}::uuid FOR UPDATE`;
              lockedTeamId = item.teamId;
            }
            await lockSubmissionForUpdate(tx, item.id);
            const submission = await tx.submission.findUniqueOrThrow({
              where: { id: item.id },
              select: {
                id: true,
                teamId: true,
                status: true,
                submittedVersionNo: true,
                linkFixDeadline: true,
                officialLinkCheck: true,
              },
            });
            const versionNo = submission.submittedVersionNo;
            if (versionNo === null) throw new ApiError("CONFLICT");
            const check = officialLinkCheckSchema.safeParse(submission.officialLinkCheck);
            const version = await tx.submissionVersion.findUnique({
              where: { submissionId_versionNo: { submissionId: submission.id, versionNo } },
              select: { source: true, content: true },
            });
            const manifest = officialLinksManifestSchema.safeParse(version?.content);
            if (
              !check.success ||
              !manifest.success ||
              check.data.version !== versionNo ||
              !(version?.source === "OFFICIAL" || version?.source === "LINK_FIX")
            ) {
              throw new ApiError("CONFLICT");
            }
            const manifestLinks = manifest.data.linksSnapshot;
            if (
              check.data.links.length !== manifestLinks.length ||
              check.data.links.some(
                (link) =>
                  !manifestLinks.some(
                    (snapshot) =>
                      snapshot.linkId === link.linkId &&
                      snapshot.fieldKey === link.fieldKey &&
                      snapshot.url === link.url,
                  ),
              )
            ) {
              throw new ApiError("CONFLICT");
            }
            const everyLinkPublic = check.data.links.every(
              ({ checkStatus }) => checkStatus === "PUBLIC_OK",
            );
            const expiredFix =
              submission.status === "LINK_FIX_REQUIRED" &&
              submission.linkFixDeadline !== null &&
              now > submission.linkFixDeadline &&
              check.data.expiredAt !== undefined;
            if (!everyLinkPublic && !expiredFix) throw new ApiError("CONFLICT");

            const fileIds = manifest.data.filesSnapshot.map(({ fileId }) => fileId);
            const files = await tx.submissionFile.findMany({
              where: { id: { in: fileIds }, submissionId: submission.id },
              select: { id: true, scanStatus: true },
            });
            if (
              files.length !== fileIds.length ||
              files.some(({ scanStatus }) => scanStatus !== "CLEAN")
            ) {
              throw new ApiError("CONFLICT");
            }

            const assignments = await tx.judgeAssignment.findMany({
              where: {
                competitionId: competition.id,
                roundId: round.id,
                submissionId: submission.id,
                status: { in: ["ASSIGNED", "IN_PROGRESS", "LOCKED"] },
              },
              orderBy: [{ judgeId: "asc" }, { id: "asc" }],
              select: { judgeId: true, status: true },
            });
            const eligibilityRows: JudgeEligibilityAssignment[] = [];
            for (const assignment of assignments) {
              const eligibility = await loadJudgeEligibilityForTeam(tx, {
                competitionId: competition.id,
                judgeId: assignment.judgeId,
                teamId: submission.teamId,
                assignmentStatus: assignment.status,
              });
              eligibilityRows.push({
                judgeId: assignment.judgeId,
                eligibility: eligibility.status,
                assignmentStatus: assignment.status,
              });
            }
            if (!hasMinimumEligibleJudges(eligibilityRows)) {
              throw new ApiError("MIN_JUDGES_REQUIRED");
            }
          }
        } else {
          if (round.resultsPublishedAt === null) throw new ApiError("CONFLICT");
          const [resultCount, publishedCount] = await Promise.all([
            tx.competitionResult.count({ where: { roundId: round.id } }),
            tx.competitionResult.count({ where: { roundId: round.id, status: "PUBLISHED" } }),
          ]);
          if (resultCount === 0 || resultCount !== publishedCount) throw new ApiError("CONFLICT");
        }

        const status = transitionRound({
          currentStatus: round.status as Parameters<typeof transitionRound>[0]["currentStatus"],
          targetStatus: body.status,
          requirementsMet: true,
        });
        const savedRound = await tx.round.update({
          where: { id: round.id },
          data: { status },
          select: { id: true, status: true, seq: true },
        });

        if (body.status === "JUDGING") {
          await tx.submission.updateMany({
            where: {
              roundId: round.id,
              status: { in: ["SUBMITTED", "LINK_FIX_REQUIRED"] },
            },
            data: { status: "UNDER_REVIEW" },
          });
          const lastRound = await tx.round.findFirst({
            where: { competitionId: competition.id },
            orderBy: { seq: "desc" },
            select: { seq: true },
          });
          if (lastRound?.seq === round.seq && currentCompetition.status === "PUBLISHED") {
            const previousRounds = await tx.round.findMany({
              where: { competitionId: competition.id, seq: { lt: round.seq } },
              select: { status: true, resultsPublishedAt: true },
            });
            if (
              previousRounds.some(
                ({ status: previousStatus, resultsPublishedAt }) =>
                  previousStatus !== "DONE" || resultsPublishedAt === null,
              )
            ) {
              throw new ApiError("CONFLICT");
            }
            const competitionStatus = transitionCompetition({
              currentStatus: currentCompetition.status,
              targetStatus: "JUDGING",
              action: "openJudging",
              requirementsMet: true,
            });
            await tx.competition.update({
              where: { id: competition.id },
              data: { status: competitionStatus },
            });
            await appendAuditLog(tx, {
              actorId: principal.userId,
              actorRole: role,
              action: "COMPETITION_JUDGING_OPENED",
              targetType: "COMPETITION",
              targetId: competition.id,
              beforeData: { status: currentCompetition.status },
              afterData: { status: competitionStatus },
              correlationId: toAuditCorrelationId(correlationId),
            });
          }
        }

        await appendAuditLog(tx, {
          actorId: principal.userId,
          actorRole: role,
          action: `ROUND_${body.status}`,
          targetType: "ROUND",
          targetId: savedRound.id,
          beforeData: { status: round.status, competitionStatus: currentCompetition.status },
          afterData: { status: savedRound.status },
          correlationId: toAuditCorrelationId(correlationId),
        });
        const competitionAfter = await tx.competition.findUniqueOrThrow({
          where: { id: competition.id },
          select: { status: true },
        });
        return {
          roundId: savedRound.id,
          status: savedRound.status as "OPEN" | "CLOSED" | "JUDGING" | "DONE",
          competitionStatus: competitionAfter.status,
        };
      },
      { isolationLevel: "ReadCommitted" },
    );
    return Response.json(updated, { headers: { "cache-control": "private, no-store" } });
  };
}
