// Thêm thành viên vào đội đã khóa: dùng chung cho mã mời, đường dẫn mời (T-022) và duyệt đơn (T-424).
import {
  ApiError,
  STUDENT_SYSTEM_ROLE,
  checkCompetitionAllowsTeamCreation,
  checkTeamEligibility,
  hasValidStudentIdentity,
  type TeamEligibilityStatus,
} from "@ud-nexus/core";
import { settleJoinedMember, type Prisma } from "@ud-nexus/db";

export const TEAM_FOR_MEMBER_SELECT = {
  id: true,
  competitionId: true,
  status: true,
  competition: {
    select: {
      status: true,
      registrationDeadline: true,
      minTeamSize: true,
      maxTeamSize: true,
      minUniversities: true,
      rounds: {
        select: { seq: true, status: true, opensAt: true, submissionDeadline: true },
        orderBy: { seq: "asc" as const },
      },
    },
  },
  members: {
    where: { leftAt: null },
    select: { userId: true, role: true, universityId: true },
  },
} as const satisfies Prisma.TeamSelect;

type TeamForMember = Prisma.TeamGetPayload<{ select: typeof TEAM_FOR_MEMBER_SELECT }>;

/**
 * Kiểm lại hạn đăng ký, tài khoản, định danh, một đội mỗi cuộc thi và chỗ trống rồi thêm thành viên, tính
 * lại QT3. Nơi gọi phải giữ khóa cuộc thi, đội và người dùng theo đúng thứ tự đó trước khi đọc `team`.
 */
export async function addMemberToLockedTeam(
  tx: Prisma.TransactionClient,
  team: TeamForMember,
  userId: string,
  now: Date,
): Promise<{ readonly membershipId: string; readonly status: TeamEligibilityStatus }> {
  requireOpenRegistration(team, now);
  const universityId = await requireJoinableStudent(tx, userId);

  const existingMembership = await tx.teamMember.findFirst({
    where: { competitionId: team.competitionId, userId, leftAt: null },
    select: { id: true },
  });
  if (existingMembership !== null) throw new ApiError("ALREADY_IN_TEAM");
  if (!checkTeamEligibility(team.members, team.competition).hasOpenSlot) {
    throw new ApiError("TEAM_FULL");
  }

  const { id: membershipId } = await tx.teamMember.create({
    data: {
      teamId: team.id,
      competitionId: team.competitionId,
      userId,
      universityId,
      role: "MEMBER",
      joinedAt: now,
    },
    select: { id: true },
  });
  const { status } = checkTeamEligibility([...team.members, { universityId }], team.competition);
  if (team.status !== status) {
    await tx.team.update({ where: { id: team.id }, data: { status }, select: { id: true } });
  }
  await settleJoinedMember(tx, { teamId: team.id, competitionId: team.competitionId, userId, now });
  return { membershipId, status };
}

export function requireOpenRegistration(
  { competition }: Pick<TeamForMember, "competition">,
  now: Date,
): void {
  const decision = checkCompetitionAllowsTeamCreation(competition, competition.rounds, now);
  if (decision.allowed) return;
  throw new ApiError("DEADLINE_PASSED", {
    message:
      decision.reason === "REGISTRATION_DEADLINE_PASSED"
        ? "Đã quá hạn đăng ký thành viên của cuộc thi."
        : "Cuộc thi hoặc vòng thi hiện không mở nhận thành viên mới.",
  });
}

/** Đọc lại tài khoản dưới khóa người dùng và trả trường hiện tại của sinh viên. */
export async function requireJoinableStudent(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<string> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      systemRole: true,
      accountStatus: true,
      verificationStatus: true,
      universityId: true,
      studentCode: true,
      anonymizedAt: true,
    },
  });
  if (user === null || user.anonymizedAt !== null) throw new ApiError("UNAUTHENTICATED");
  if (user.accountStatus === "SUSPENDED") throw new ApiError("ACCOUNT_SUSPENDED");
  if (user.systemRole !== STUDENT_SYSTEM_ROLE) {
    throw new ApiError("FORBIDDEN", {
      message: "Chỉ tài khoản sinh viên được tham gia đội thi.",
      hint: "Đăng nhập bằng tài khoản sinh viên để gia nhập đội.",
    });
  }
  if (!hasValidStudentIdentity(user) || user.universityId === null) {
    throw new ApiError("STUDENT_IDENTITY_REQUIRED");
  }
  return user.universityId;
}
