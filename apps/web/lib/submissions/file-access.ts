import { ApiError, checkSubmissionEditable } from "@ud-nexus/core";
import { officialFiles, type Prisma } from "@ud-nexus/db";

import { hasEliminatedPriorRound } from "./handlers";

export async function assertSubmissionFilesWritable(
  db: Prisma.TransactionClient,
  submissionId: string,
  userId: string,
  now: () => Date,
) {
  const submission = await db.submission.findFirst({
    where: { id: submissionId, team: { members: { some: { userId, leftAt: null } } } },
    select: {
      status: true,
      team: { select: { id: true, competitionId: true, status: true } },
      round: {
        select: {
          competitionId: true,
          seq: true,
          status: true,
          submissionDeadline: true,
          competition: { select: { status: true } },
        },
      },
    },
  });
  if (!submission || submission.team.competitionId !== submission.round.competitionId) {
    throw new ApiError("NOT_FOUND");
  }

  const isEliminated = await hasEliminatedPriorRound(
    db,
    submission.team.competitionId,
    submission.team.id,
    submission.round.seq,
  );
  const currentTime = now();
  if (currentTime > submission.round.submissionDeadline) throw new ApiError("DEADLINE_PASSED");
  const decision = checkSubmissionEditable({
    teamStatus: submission.team.status,
    competitionStatus: submission.round.competition.status,
    isEliminated,
    submissionStatus: submission.status,
    roundStatus: submission.round.status,
    submissionDeadline: submission.round.submissionDeadline,
    now: currentTime,
  });
  if (!decision.editable) {
    throw new ApiError(decision.errorCode, { message: decision.message, hint: decision.hint });
  }
}

export async function findDownloadableSubmissionFile(
  db: Prisma.TransactionClient,
  submissionId: string,
  fileId: string,
  userId: string,
) {
  const file = await db.submissionFile.findFirst({
    where: { id: fileId, submissionId, scanStatus: "CLEAN" },
    select: {
      id: true,
      storageKey: true,
      originalName: true,
      mimeType: true,
      sizeBytes: true,
      submission: {
        select: {
          submittedVersionNo: true,
          roundId: true,
          team: {
            select: {
              competitionId: true,
              members: { where: { userId, leftAt: null }, select: { id: true } },
            },
          },
          round: {
            select: {
              competitionId: true,
              competition: {
                select: {
                  invitations: {
                    where: {
                      kind: "JUDGE",
                      status: "ACCEPTED",
                      acceptedById: userId,
                      revokedAt: null,
                    },
                    select: { id: true },
                    take: 1,
                  },
                  organizerUnit: {
                    select: {
                      members: { where: { userId, revokedAt: null }, select: { userId: true } },
                    },
                  },
                },
              },
            },
          },
          judgeAssignments: {
            where: { judgeId: userId, status: { in: ["ASSIGNED", "IN_PROGRESS", "LOCKED"] } },
            select: { competitionId: true, roundId: true },
          },
        },
      },
    },
  });
  if (!file) throw new ApiError("NOT_FOUND");
  const { submission } = file;
  const { competitionId, competition } = submission.round;
  if (competitionId !== submission.team.competitionId) throw new ApiError("NOT_FOUND");
  if (submission.team.members.length > 0) return file;

  const isOrganizer = competition.organizerUnit.members.length > 0;
  const isAssignedJudge =
    competition.invitations.length > 0 &&
    submission.judgeAssignments.some(
      (assignment) =>
        assignment.competitionId === competitionId && assignment.roundId === submission.roundId,
    );
  // T-093/T-094: only a matching BOOKED/DONE booking can grant access to a mentor.
  if ((!isOrganizer && !isAssignedJudge) || submission.submittedVersionNo === null) {
    throw new ApiError("NOT_FOUND");
  }
  const official = await db.submissionVersion.findFirst({
    where: {
      submissionId,
      versionNo: submission.submittedVersionNo,
      ...officialFiles({ fileId: file.id, objectKey: file.storageKey }),
    },
    select: { id: true },
  });
  if (!official) throw new ApiError("NOT_FOUND");
  return file;
}
