import { randomUUID } from "node:crypto";

import { ApiError, buildNotifyEvent } from "@ud-nexus/core";
import {
  appendAuditLog,
  enqueueEvent,
  toAuditCorrelationId,
  type PrismaClient,
} from "@ud-nexus/db";

import { competitionOrganizerIds } from "@/lib/access/organizer-judge-separation";
import type { ApiHandler } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { requireSession } from "@/lib/auth/guard";

import {
  lockCompetitionForOrganizer,
  organizerPrincipal,
} from "@/lib/access/competition-organizer";
import { lockTeamForUpdate } from "@/lib/locks/team";
import { notifyJudgeAssignment } from "./assignment-notice";
import type { reviewJudgeFacultyEndpoint } from "./faculty-review-endpoints";

export interface ReviewJudgeFacultyDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly session: typeof requireSession;
}

export const reviewJudgeFacultyDeps: ReviewJudgeFacultyDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  session: requireSession,
};

export function createReviewJudgeFacultyHandler(
  deps: ReviewJudgeFacultyDeps,
): ApiHandler<typeof reviewJudgeFacultyEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const session = await deps.session(prisma, request, deps.now());
    const reviewerId = session.user.id;
    const result = await prisma.$transaction(
      async (tx) => {
        const competition = await lockCompetitionForOrganizer(
          tx,
          organizerPrincipal(session),
          params.competitionId,
        );

        await tx.$queryRaw`
          SELECT id FROM invitations
          WHERE kind = 'JUDGE' AND competition_id = ${competition.id}::uuid
            AND accepted_by_id = ${params.judgeId}::uuid AND status = 'ACCEPTED'
          FOR UPDATE
        `;
        const invitation = await tx.invitation.findFirst({
          where: {
            kind: "JUDGE",
            competitionId: competition.id,
            acceptedById: params.judgeId,
            status: "ACCEPTED",
          },
          select: { id: true, coiDeclaredAt: true, facultyReviewVersion: true },
        });
        if (invitation === null || invitation.coiDeclaredAt === null) {
          throw new ApiError("NOT_FOUND");
        }
        const facultyDeclarations = await tx.judgeConflict.count({
          where: {
            competitionId: competition.id,
            judgeId: params.judgeId,
            teamId: null,
            faculty: { not: null },
          },
        });
        if (facultyDeclarations === 0) throw new ApiError("NOT_FOUND");

        await lockTeamForUpdate(tx, params.teamId);
        const team = await tx.team.findFirst({
          where: { id: params.teamId, competitionId: competition.id },
          select: { id: true },
        });
        if (team === null) throw new ApiError("NOT_FOUND");

        const activeMembers = await tx.teamMember.findMany({
          where: { teamId: team.id, competitionId: competition.id, leftAt: null },
          orderBy: { id: "asc" },
          select: { id: true },
        });
        const activeMemberIds = activeMembers.map((member) => member.id.toLowerCase());
        const submittedMemberIds = [
          ...new Set(body.reviewedMemberIds.map((id) => id.toLowerCase())),
        ].sort();
        const activeMemberSet = new Set(activeMemberIds);
        if (
          activeMemberIds.length === 0 ||
          submittedMemberIds.some((id) => !activeMemberSet.has(id)) ||
          (body.status === "CLEARED" &&
            (submittedMemberIds.length !== activeMemberIds.length ||
              submittedMemberIds.some((id, index) => id !== activeMemberIds[index])))
        ) {
          throw new ApiError("CONFLICT", {
            message: "Danh sách thành viên đã thay đổi hoặc chưa được rà soát đầy đủ.",
            hint: "Tải lại đội, đối chiếu dữ liệu hiện tại rồi gửi lại kết quả.",
          });
        }

        const facultyReviewVersion = invitation.facultyReviewVersion ?? randomUUID();
        if (invitation.facultyReviewVersion === null) {
          await tx.invitation.update({
            where: { id: invitation.id },
            data: { facultyReviewVersion },
          });
        }
        const previous = await tx.judgeFacultyReview.findFirst({
          where: {
            competitionId: competition.id,
            judgeId: params.judgeId,
            teamId: team.id,
            facultyReviewVersion,
          },
          orderBy: [{ reviewedAt: "desc" }, { id: "desc" }],
        });
        if (
          previous?.status === body.status &&
          previous.rosterMemberIds.length === activeMemberIds.length &&
          previous.rosterMemberIds.every(
            (id, index) => id.toLowerCase() === activeMemberIds[index],
          ) &&
          previous.reason === body.reason &&
          previous.evidence === body.evidence &&
          previous.reviewedMemberIds.map((id) => id.toLowerCase()).join(",") ===
            submittedMemberIds.join(",")
        ) {
          return {
            teamId: team.id,
            status: body.status,
            reviewedAt: previous.reviewedAt,
            reviewedById: previous.reviewedById,
            reviewedMemberCount: previous.reviewedMemberIds.length,
          };
        }

        const now = deps.now();
        const review = await tx.judgeFacultyReview.create({
          data: {
            competitionId: competition.id,
            judgeId: params.judgeId,
            teamId: team.id,
            status: body.status,
            reason: body.reason,
            evidence: body.evidence,
            facultyReviewVersion,
            reviewedMemberIds: submittedMemberIds,
            rosterMemberIds: activeMemberIds,
            reviewedById: reviewerId,
            reviewedAt: now,
          },
        });
        await appendAuditLog(tx, {
          actorId: reviewerId,
          actorRole: competition.role,
          action: "JUDGE_FACULTY_REVIEWED",
          targetType: "JUDGE_FACULTY_REVIEW",
          targetId: review.id,
          reason: "Rà soát xung đột lợi ích theo khoa.",
          beforeData: previous
            ? { status: previous.status, reviewedMemberCount: previous.reviewedMemberIds.length }
            : null,
          afterData: {
            status: review.status,
            judgeId: review.judgeId,
            teamId: review.teamId,
            facultyReviewVersion: review.facultyReviewVersion,
            reviewedMemberCount: review.reviewedMemberIds.length,
          },
          correlationId: toAuditCorrelationId(correlationId),
          createdAt: now,
        });

        if (review.status === "CONFLICT") {
          const assignments = await tx.judgeAssignment.findMany({
            where: {
              competitionId: competition.id,
              judgeId: params.judgeId,
              status: { in: ["ASSIGNED", "IN_PROGRESS"] },
              submission: { teamId: team.id },
            },
            orderBy: { id: "asc" },
            select: { id: true, status: true, roundId: true, dueAt: true },
          });
          if (assignments.length > 0) {
            await tx.judgeAssignment.updateMany({
              where: { id: { in: assignments.map((assignment) => assignment.id) } },
              data: { status: "REPLACED" },
            });
            for (const assignment of assignments) {
              await appendAuditLog(tx, {
                actorId: reviewerId,
                actorRole: competition.role,
                action: "JUDGE_ASSIGNMENT_COI_REPLACED",
                targetType: "JUDGE_ASSIGNMENT",
                targetId: assignment.id,
                reason: "Ban tổ chức xác nhận xung đột lợi ích theo khoa.",
                beforeData: { status: assignment.status },
                afterData: { status: "REPLACED", competitionId: competition.id, teamId: team.id },
                correlationId: toAuditCorrelationId(correlationId),
                createdAt: now,
              });
              await notifyJudgeAssignment(tx, {
                kind: "REPLACED",
                judgeId: params.judgeId,
                roundId: assignment.roundId,
                assignmentIds: [assignment.id],
                dueAt: assignment.dueAt,
              });
            }
          }
          const recipientIds = [...(await competitionOrganizerIds(tx, competition.id))];
          for (let offset = 0; offset < recipientIds.length; offset += 1000) {
            await enqueueEvent(
              tx,
              buildNotifyEvent({
                aggregateType: "JUDGE_FACULTY_REVIEW",
                aggregateId: review.id,
                dedupeKey: `judge-faculty-review:${review.id}:${offset}`,
                type: "JUDGE_FACULTY_REVIEWED",
                eventGroup: "ROLE_EVENTS",
                recipientIds: recipientIds.slice(offset, offset + 1000),
                title: "Kết quả rà soát xung đột lợi ích theo khoa",
                body: `Ban tổ chức đã xác định có xung đột cần xử lý trong Hội đồng chấm. Mở trang Hội đồng chấm để xem và thay phân công.`,
                linkPath: `/organizer/competitions/${competition.id}/judges`,
              }),
            );
          }
        }

        return {
          teamId: review.teamId,
          status: review.status as "CONFLICT" | "CLEARED",
          reviewedAt: review.reviewedAt,
          reviewedById: review.reviewedById,
          reviewedMemberCount: review.reviewedMemberIds.length,
        };
      },
      { isolationLevel: "ReadCommitted" },
    );

    return Response.json(
      { ...result, reviewedAt: result.reviewedAt.toISOString() },
      { headers: { "cache-control": "private, no-store" } },
    );
  };
}
