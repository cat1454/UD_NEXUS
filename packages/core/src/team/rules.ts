// Quy tắc nghiệp vụ thuần của T-021 cho đội thi: QT1 (định danh sinh viên),
// điều kiện mở cuộc thi/vòng thi khi lập đội và chọn vòng thi hiện tại (U05).
// Hàm checkTeamEligibility (QT3) thuộc phạm vi T-033 (#33) và được tách tệp riêng
// (packages/core/src/team/eligibility.ts) để không xung đột khi tích hợp.

export const TEAM_STATUSES = ["RECRUITING", "ELIGIBLE", "WITHDRAWN"] as const;
export type TeamStatus = (typeof TEAM_STATUSES)[number];

export const TEAM_SOURCES = ["DIRECT", "DROP_SESSION", "FEED", "RESEARCH"] as const;
export type TeamSource = (typeof TEAM_SOURCES)[number];

export const TEAM_MEMBER_ROLES = ["LEADER", "MEMBER"] as const;
export type TeamMemberRole = (typeof TEAM_MEMBER_ROLES)[number];

export const TEAM_NAME_MAX_LENGTH = 120;

export interface StudentIdentitySnapshot {
  readonly universityId: string | null;
  readonly verificationStatus: string;
  readonly studentCode: string | null;
}

/**
 * Kiểm tra tài khoản sinh viên đã có định danh hợp lệ theo QT1 để tạo hoặc gia nhập đội:
 * - Đã được xác minh qua email trường / OTP (`DOMAIN_VERIFIED`) hoặc BTC/Admin (`MANUALLY_VERIFIED`) và có `universityId`; HOẶC
 * - Đã khai báo dự phòng Trường thành viên (`universityId`) kèm Mã số sinh viên (`studentCode`) ở trạng thái `UNVERIFIED`.
 */
export function hasValidStudentIdentity(user: StudentIdentitySnapshot): boolean {
  if (user.universityId === null || user.universityId === "") return false;
  if (user.verificationStatus === "DOMAIN_VERIFIED") return true;
  if (user.verificationStatus === "MANUALLY_VERIFIED") return true;
  if (user.verificationStatus === "UNVERIFIED") {
    return user.studentCode !== null && user.studentCode.trim() !== "";
  }
  return false;
}

/**
 * Quản trị viên đã từ chối xác minh và tài khoản chưa được xác minh lại (chốt ngày 23/12/2026).
 * Sửa trường hoặc MSSV chỉ đưa hồ sơ về hàng chờ xét, chưa gỡ chặn; nếu không, đổi một ký tự là qua.
 */
export function isStudentVerificationRejected(user: {
  readonly verificationStatus: string;
  readonly adminRejectedVersion: number | null;
}): boolean {
  return user.verificationStatus === "UNVERIFIED" && user.adminRejectedVersion !== null;
}

export interface CompetitionWindowSnapshot {
  readonly status: string;
  readonly registrationDeadline: Date;
}

export interface RoundWindowSnapshot {
  readonly seq: number;
  readonly status: string;
  readonly opensAt: Date;
  readonly submissionDeadline: Date;
}

export type TeamCreationWindowDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly reason:
        "COMPETITION_NOT_PUBLISHED" | "REGISTRATION_DEADLINE_PASSED" | "NO_OPEN_ROUND";
    };

/**
 * Kiểm tra cuộc thi và vòng thi có đang cho phép tạo đội (API-21, U05):
 * - Cuộc thi phải ở trạng thái `PUBLISHED`.
 * - Chưa quá hạn đăng ký (`now <= registrationDeadline`).
 * - Có ít nhất một vòng thi đang `OPEN` chưa quá `submissionDeadline`, HOẶC vòng 1 (`seq === 1`) đang `UPCOMING`
 *   chưa quá `submissionDeadline` (cho phép lập đội sớm trong thời hạn đăng ký trước khi vòng 1 mở nộp bài).
 */
export function checkCompetitionAllowsTeamCreation(
  competition: CompetitionWindowSnapshot,
  rounds: readonly RoundWindowSnapshot[],
  now: Date,
): TeamCreationWindowDecision {
  if (competition.status !== "PUBLISHED") {
    return { allowed: false, reason: "COMPETITION_NOT_PUBLISHED" };
  }
  if (now.getTime() > competition.registrationDeadline.getTime()) {
    return { allowed: false, reason: "REGISTRATION_DEADLINE_PASSED" };
  }
  const hasEligibleRound = rounds.some(
    (round) =>
      now.getTime() <= round.submissionDeadline.getTime() &&
      (round.status === "OPEN" || (round.seq === 1 && round.status === "UPCOMING")),
  );
  if (!hasEligibleRound) {
    return { allowed: false, reason: "NO_OPEN_ROUND" };
  }
  return { allowed: true };
}

/**
 * Chọn vòng thi hiện tại hiển thị trong Không gian đội thi (API-22):
 * ưu tiên vòng đang `OPEN` (nhỏ nhất theo `seq`), tiếp đến `JUDGING`, `UPCOMING`,
 * và cuối cùng là vòng `CLOSED`/`DONE` gần nhất (lớn nhất theo `seq`).
 */
export function pickCurrentRound<TRound extends Pick<RoundWindowSnapshot, "seq" | "status">>(
  rounds: readonly TRound[],
): TRound | null {
  if (rounds.length === 0) return null;
  const sortedAsc = [...rounds].sort((a, b) => a.seq - b.seq);

  const openRound = sortedAsc.find((r) => r.status === "OPEN");
  if (openRound !== undefined) return openRound;

  const judgingRound = sortedAsc.find((r) => r.status === "JUDGING");
  if (judgingRound !== undefined) return judgingRound;

  const upcomingRound = sortedAsc.find((r) => r.status === "UPCOMING");
  if (upcomingRound !== undefined) return upcomingRound;

  return sortedAsc[sortedAsc.length - 1] ?? null;
}

/** U06: đổi thành viên hoặc Trưởng nhóm trước khi cổng nộp của vòng hiện tại đóng. */
export function isTeamMembershipChangeOpen(
  competitionStatus: string,
  rounds: readonly Pick<RoundWindowSnapshot, "seq" | "status" | "submissionDeadline">[],
  now: Date,
): boolean {
  const round = pickCurrentRound(rounds);
  return (
    competitionStatus === "PUBLISHED" &&
    round !== null &&
    (round.status === "OPEN" || (round.seq === 1 && round.status === "UPCOMING")) &&
    now <= round.submissionDeadline
  );
}
