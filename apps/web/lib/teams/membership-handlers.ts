import { ApiError, checkTeamEligibility, isTeamMembershipChangeOpen } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { lockSubmissionForUpdate } from "@/lib/submissions/lock";

import type { removeTeamMemberEndpoint, transferTeamLeaderEndpoint } from "./endpoints";
import type { TeamsDeps } from "./handlers";
import { lockTeamForUpdate, lockUserIdentityForUpdate } from "./lock";

type MembershipDeps = Pick<TeamsDeps, "prisma" | "now">;

export function createRemoveTeamMemberHandler(
  deps: MembershipDeps,
): ApiHandler<typeof removeTeamMemberEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    const targetUserId = params.userId.toLowerCase();
    const isSelf = userId === targetUserId;

    await prisma.$transaction(async (tx) => {
      const { team, actor } = await loadActiveTeam(tx, params.teamId, userId);
      if (!isSelf && actor.role !== "LEADER") {
        throw new ApiError("NOT_TEAM_LEADER");
      }
      const target = team.members.find((member) => member.userId === targetUserId);
      if (target === undefined) {
        throw new ApiError("NOT_FOUND");
      }

      // T-055 đọc quyền dưới khóa hồ sơ. Giữ thứ tự đội → hồ sơ như luồng nộp chính thức.
      const submissions = await tx.submission.findMany({
        where: { teamId: team.id },
        select: { id: true },
        orderBy: { id: "asc" },
      });
      for (const { id } of submissions) {
        await lockSubmissionForUpdate(tx, id);
      }

      const { now, competition } = await requireMembershipChangeWindow(tx, team, userId, deps.now);
      if (target.role === "LEADER") {
        throw new ApiError("CONFLICT", {
          message: "Trưởng nhóm phải chuyển giao vai trò trước khi rời đội.",
          hint: "Chuyển giao cho một thành viên đang hoạt động rồi thử rời đội lại.",
        });
      }

      await tx.teamMember.update({
        where: { id: target.id },
        data: { leftAt: now, removedById: isSelf ? null : userId },
      });
      const { status } = checkTeamEligibility(
        team.members.filter((member) => member.id !== target.id),
        competition,
      );
      if (team.status !== status) {
        await tx.team.update({ where: { id: team.id }, data: { status } });
      }
    });

    return new Response(null, { status: 204 });
  };
}

export function createTransferTeamLeaderHandler(
  deps: MembershipDeps,
): ApiHandler<typeof transferTeamLeaderEndpoint> {
  return async ({ params, body, request }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    const newLeaderUserId = body.newLeaderUserId.toLowerCase();

    const result = await prisma.$transaction(async (tx) => {
      const { team, actor } = await loadActiveTeam(tx, params.teamId, userId);
      if (actor.role !== "LEADER") {
        throw new ApiError("NOT_TEAM_LEADER");
      }
      if (newLeaderUserId === userId) {
        throw new ApiError("VALIDATION_ERROR", {
          details: {
            fields: [
              {
                location: "body",
                field: "newLeaderUserId",
                message: "Chọn một thành viên khác đang hoạt động trong đội.",
              },
            ],
          },
        });
      }
      const target = team.members.find((member) => member.userId === newLeaderUserId);
      if (target === undefined) {
        throw new ApiError("NOT_FOUND");
      }

      await requireMembershipChangeWindow(tx, team, userId, deps.now);

      // Hạ vai trò cũ trước để không vi phạm unique index ux_team_one_leader.
      await tx.teamMember.update({ where: { id: actor.id }, data: { role: "MEMBER" } });
      await tx.teamMember.update({ where: { id: target.id }, data: { role: "LEADER" } });
      return { teamId: team.id, leaderUserId: target.userId };
    });

    return Response.json(result);
  };
}

async function loadActiveTeam(tx: Prisma.TransactionClient, teamId: string, userId: string) {
  await lockTeamForUpdate(tx, teamId);
  const team = await tx.team.findUnique({
    where: { id: teamId, members: { some: { userId, leftAt: null } } },
    select: {
      id: true,
      status: true,
      competitionId: true,
      members: {
        where: { leftAt: null },
        select: { id: true, userId: true, role: true, universityId: true },
      },
    },
  });
  const actor = team?.members.find((member) => member.userId === userId);
  if (team === null || actor === undefined) {
    throw new ApiError("NOT_FOUND");
  }
  if (team.status === "WITHDRAWN") {
    throw new ApiError("CONFLICT", {
      message: "Đội đã rút khỏi cuộc thi.",
      hint: "Chỉ có thể thay đổi thành viên của đội đang dự thi.",
    });
  }
  return { team, actor };
}

async function requireMembershipChangeWindow(
  tx: Prisma.TransactionClient,
  team: { competitionId: string },
  userId: string,
  clock: () => Date,
) {
  // QT1: tài khoản có thể bị khóa trong lúc request đang chờ giao dịch khác.
  await lockUserIdentityForUpdate(tx, userId);
  const account = await tx.user.findUnique({
    where: { id: userId },
    select: { accountStatus: true, anonymizedAt: true },
  });
  if (account === null || account.anonymizedAt !== null) {
    throw new ApiError("UNAUTHENTICATED");
  }
  if (account.accountStatus === "SUSPENDED") {
    throw new ApiError("ACCOUNT_SUSPENDED");
  }

  const competition = await tx.competition.findUniqueOrThrow({
    where: { id: team.competitionId },
    select: {
      status: true,
      minTeamSize: true,
      maxTeamSize: true,
      minUniversities: true,
      rounds: { select: { seq: true, status: true, submissionDeadline: true } },
    },
  });
  const now = clock();
  if (!isTeamMembershipChangeOpen(competition.status, competition.rounds, now)) {
    throw new ApiError("DEADLINE_PASSED", {
      message:
        "Cổng nộp bài của vòng hiện tại không cho phép thay đổi thành viên hoặc Trưởng nhóm.",
      hint: "Kiểm tra trạng thái cuộc thi và hạn nộp bài của vòng hiện tại.",
    });
  }
  return { now, competition };
}
