// API-68: lập đội 2 người từ kênh Bảng tin mà hai bên đã xem danh tính nhau (N07, QT1, QT3, QT5, T-123).
import {
  ApiError,
  STUDENT_SYSTEM_ROLE,
  buildTeamCreatedFromContactEvent,
  checkCompetitionAllowsTeamCreation,
  checkTeamEligibility,
  hasValidStudentIdentity,
} from "@ud-nexus/core";
import { cancelPendingApplications, enqueueEvent, type Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { lockJudgingCompetition } from "@/lib/locks/judging-competition";

import type { createTeamFromContactEndpoint } from "./endpoints";
import {
  COMPETITION_FOR_CREATE_SELECT,
  createTeamWithInvite,
  toCreatedTeamResponse,
  type TeamsDeps,
} from "./handlers";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

type Tx = Prisma.TransactionClient;

const MEMBER_ACCOUNT_SELECT = {
  id: true,
  systemRole: true,
  accountStatus: true,
  anonRestrictedUntil: true,
  verificationStatus: true,
  universityId: true,
  studentCode: true,
  anonymizedAt: true,
} as const satisfies Prisma.UserSelect;

type MemberAccount = Prisma.UserGetPayload<{ select: typeof MEMBER_ACCOUNT_SELECT }>;

/**
 * Khóa dòng kênh rồi trả ID bên còn lại. Mọi trường hợp không dùng được kênh (không tồn tại, không phải
 * của mình, chưa hoặc không còn REVEALED vì rời kênh hay chặn) đều trả cùng một lỗi để không dò được kênh.
 */
async function lockRevealedPeer(tx: Tx, connectionId: string, userId: string): Promise<string> {
  await tx.$queryRaw`SELECT id FROM feed_connections WHERE id = ${connectionId}::uuid FOR UPDATE`;
  const connection = await tx.feedConnection.findFirst({
    where: {
      id: connectionId,
      status: "REVEALED",
      revealByPoster: true,
      revealByCommenter: true,
      OR: [{ posterId: userId }, { commenterId: userId }],
    },
    select: { posterId: true, commenterId: true },
  });
  if (connection === null) {
    throw new ApiError("FORBIDDEN", {
      message: "Bạn chỉ lập được đội từ kênh mà hai bên đã cùng xem danh tính.",
      hint: "Mở kênh trao đổi trên Bảng tin và kiểm tra trạng thái trước khi thử lại.",
    });
  }
  return connection.posterId === userId ? connection.commenterId : connection.posterId;
}

/** ACTIVE thật tại `now`; hạn chế ẩn danh đã hết hạn được coi là ACTIVE như khi chốt phòng ghép đội. */
function isActiveAccount(user: MemberAccount, now: Date): boolean {
  if (user.anonymizedAt !== null) return false;
  if (user.accountStatus === "ACTIVE") return true;
  return (
    user.accountStatus === "ANON_RESTRICTED" &&
    user.anonRestrictedUntil !== null &&
    user.anonRestrictedUntil <= now
  );
}

/** Đọc lại hai tài khoản dưới khóa. Lỗi không nói rõ bên nào để không lộ tình trạng của người kia. */
async function loadLockedMembers(tx: Tx, userId: string, peerId: string, now: Date) {
  // Mã người dùng tăng dần, cùng thứ tự với chốt phòng ghép đội.
  for (const id of [userId, peerId].sort()) await lockUserIdentityForUpdate(tx, id);
  const users = await tx.user.findMany({
    where: { id: { in: [userId, peerId] } },
    select: MEMBER_ACCOUNT_SELECT,
  });
  const me = users.find((user) => user.id === userId);
  const peer = users.find((user) => user.id === peerId);
  if (
    me === undefined ||
    peer === undefined ||
    !isActiveAccount(me, now) ||
    !isActiveAccount(peer, now)
  ) {
    throw new ApiError("CONFLICT", {
      message: "Một trong hai tài khoản hiện không hoạt động nên chưa thể lập đội.",
      hint: "Liên hệ người còn lại hoặc thử lại sau.",
    });
  }
  if (!hasValidStudentIdentity(me) || me.universityId === null) {
    throw new ApiError("STUDENT_IDENTITY_REQUIRED");
  }
  if (
    peer.systemRole !== STUDENT_SYSTEM_ROLE ||
    !hasValidStudentIdentity(peer) ||
    peer.universityId === null
  ) {
    throw new ApiError("CONFLICT", {
      message: "Liên hệ này chưa đủ điều kiện dự thi nên chưa thể lập đội.",
      hint: "Nhờ người ấy hoàn thiện xác minh sinh viên rồi thử lại.",
    });
  }
  return [
    { userId, universityId: me.universityId, role: "LEADER" },
    { userId: peerId, universityId: peer.universityId, role: "MEMBER" },
  ] as const;
}

export function createTeamFromContactHandler(
  deps: TeamsDeps,
): ApiHandler<typeof createTeamFromContactEndpoint> {
  return async ({ body, request, correlationId }) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now());
    if (session.user.systemRole !== STUDENT_SYSTEM_ROLE) {
      throw new ApiError("FORBIDDEN", {
        message: "Chỉ tài khoản sinh viên được tạo đội thi.",
        hint: "Đăng nhập bằng tài khoản sinh viên để tạo đội.",
      });
    }
    if (!hasValidStudentIdentity(session.user)) throw new ApiError("STUDENT_IDENTITY_REQUIRED");

    const created = await createTeamWithInvite(
      deps,
      { competitionId: body.competitionId, name: body.name, userId: session.userId },
      async (tx, invite, progress) => {
        // Thứ tự khóa: cuộc thi → kênh → người dùng (cùng chiều cuộc thi → đội → người dùng của T-022).
        await lockJudgingCompetition(tx, body.competitionId);
        const peerId = await lockRevealedPeer(tx, body.connectionId, session.userId);
        const now = deps.now();
        const members = await loadLockedMembers(tx, session.userId, peerId, now);

        const competition = await tx.competition.findUniqueOrThrow({
          where: { id: body.competitionId },
          select: COMPETITION_FOR_CREATE_SELECT,
        });
        if (competition.status === "DRAFT") throw new ApiError("NOT_FOUND");
        if (!checkCompetitionAllowsTeamCreation(competition, competition.rounds, now).allowed) {
          throw new ApiError("ROUND_NOT_OPEN");
        }
        if (competition.maxTeamSize < members.length) throw new ApiError("TEAM_FULL");

        const membership = await tx.teamMember.findFirst({
          where: {
            competitionId: competition.id,
            userId: { in: members.map((member) => member.userId) },
            leftAt: null,
          },
          select: { id: true },
        });
        if (membership !== null) throw alreadyInTeam();

        const team = await tx.team.create({
          data: {
            competitionId: competition.id,
            name: body.name,
            status: checkTeamEligibility(members, competition).status,
            source: "FEED",
            createdFromFeedConnectionId: body.connectionId,
            ...invite,
          },
          select: { id: true, status: true },
        });
        progress.step = "member";
        await tx.teamMember.createMany({
          data: members.map((member) => ({
            ...member,
            teamId: team.id,
            competitionId: competition.id,
            joinedAt: now,
          })),
        });
        progress.step = "done";
        await cancelPendingApplications(
          tx,
          competition.id,
          members.map((member) => member.userId),
          now,
        );
        await enqueueEvent(tx, {
          ...buildTeamCreatedFromContactEvent({ teamId: team.id, memberUserId: peerId }),
          correlationId,
        });
        return team;
      },
    );
    return toCreatedTeamResponse(created);
  };
}

function alreadyInTeam(): ApiError {
  return new ApiError("ALREADY_IN_TEAM", {
    message: "Bạn hoặc liên hệ này đã thuộc một đội của cuộc thi.",
    hint: "Chọn cuộc thi khác, hoặc rời đội cũ trước khi lập đội mới.",
  });
}
