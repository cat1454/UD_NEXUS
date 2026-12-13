// Quy tắc điều kiện quy mô và liên trường của đội thi (QT3, U05, U06, U08, N04, N07).
// Hàm thuần dùng chung cho Web, Realtime và Worker; cập nhật teams.status trong cùng giao dịch
// mỗi khi thêm/bớt thành viên (không tự ghi đè đội đã WITHDRAWN).

export const TEAM_ELIGIBILITY_STATUSES = ["RECRUITING", "ELIGIBLE"] as const;
export type TeamEligibilityStatus = (typeof TEAM_ELIGIBILITY_STATUSES)[number];

/** Thứ tự cố định các lý do đội chưa đạt điều kiện QT3. */
export const TEAM_ELIGIBILITY_REASONS = [
  "TEAM_TOO_SMALL",
  "TEAM_TOO_LARGE",
  "INSUFFICIENT_UNIVERSITIES",
] as const;
export type TeamEligibilityReason = (typeof TEAM_ELIGIBILITY_REASONS)[number];

/** Thành viên đội truyền vào từ `team_members` (chụp `university_id` lúc gia nhập). */
export interface TeamEligibilityMember {
  readonly universityId: string;
  /** Khác null/undefined nghĩa là thành viên đã rời hoặc bị loại, không tính vào đội. */
  readonly leftAt?: Date | null;
}

/** Cấu hình quy mô và liên trường của cuộc thi (bảng `competitions`). */
export interface TeamEligibilityRules {
  readonly minTeamSize: number;
  readonly maxTeamSize: number;
  readonly minUniversities: number;
}

export interface TeamEligibilityResult {
  /** `true` khi đội đạt cả sĩ số `[minTeamSize, maxTeamSize]` lẫn số trường tối thiểu. */
  readonly eligible: boolean;
  /** Trạng thái tương ứng cho `teams.status` (trừ đội đã `WITHDRAWN`). */
  readonly status: TeamEligibilityStatus;
  /** Số thành viên đang hoạt động (`leftAt == null`). */
  readonly memberCount: number;
  /** Số trường thành viên khác nhau trong nhóm thành viên đang hoạt động. */
  readonly universityCount: number;
  /** Đạt điều kiện sĩ số: `minTeamSize <= memberCount <= maxTeamSize`. */
  readonly teamSizeOk: boolean;
  /** Đạt điều kiện liên trường: `universityCount >= minUniversities`. */
  readonly interSchoolOk: boolean;
  /** Đội còn chỗ để nhận thêm thành viên (`memberCount < maxTeamSize`). */
  readonly hasOpenSlot: boolean;
  /** Rỗng khi `eligible === true`; không trùng lặp, theo thứ tự `TEAM_ELIGIBILITY_REASONS`. */
  readonly reasons: readonly TeamEligibilityReason[];
}

/**
 * Kiểm tra điều kiện quy mô và liên trường của một đội thi theo QT3.
 * Trả đầy đủ mọi lý do chưa đạt để danh sách kiểm tra tiền nộp (U08) và giao diện đội (U05)
 * hiển thị cùng lúc cho sinh viên.
 */
export function checkTeamEligibility(
  members: readonly TeamEligibilityMember[],
  competition: TeamEligibilityRules,
): TeamEligibilityResult {
  assertValidRules(competition);

  const activeMembers = members.filter(
    (member) => member.leftAt === undefined || member.leftAt === null,
  );
  const memberCount = activeMembers.length;

  const universities = new Set<string>();
  for (const member of activeMembers) {
    if (member.universityId.trim() === "") {
      throw new RangeError("universityId của thành viên không được rỗng.");
    }
    universities.add(member.universityId);
  }
  const universityCount = universities.size;

  const tooSmall = memberCount < competition.minTeamSize;
  const tooLarge = memberCount > competition.maxTeamSize;
  const teamSizeOk = !tooSmall && !tooLarge;
  const interSchoolOk = universityCount >= competition.minUniversities;
  const hasOpenSlot = memberCount < competition.maxTeamSize;

  const failed = new Set<TeamEligibilityReason>();
  if (tooSmall) failed.add("TEAM_TOO_SMALL");
  if (tooLarge) failed.add("TEAM_TOO_LARGE");
  if (!interSchoolOk) failed.add("INSUFFICIENT_UNIVERSITIES");

  const reasons = TEAM_ELIGIBILITY_REASONS.filter((reason) => failed.has(reason));
  const eligible = reasons.length === 0;

  return {
    eligible,
    status: eligible ? "ELIGIBLE" : "RECRUITING",
    memberCount,
    universityCount,
    teamSizeOk,
    interSchoolOk,
    hasOpenSlot,
    reasons,
  };
}

function assertValidRules(rules: TeamEligibilityRules): void {
  const { minTeamSize, maxTeamSize, minUniversities } = rules;
  if (!Number.isInteger(minTeamSize) || minTeamSize < 1) {
    throw new RangeError(`minTeamSize phải là số nguyên >= 1, nhận ${minTeamSize}.`);
  }
  if (!Number.isInteger(maxTeamSize) || maxTeamSize < minTeamSize) {
    throw new RangeError(
      `maxTeamSize (${maxTeamSize}) phải là số nguyên >= minTeamSize (${minTeamSize}).`,
    );
  }
  if (!Number.isInteger(minUniversities) || minUniversities < 1) {
    throw new RangeError(`minUniversities phải là số nguyên >= 1, nhận ${minUniversities}.`);
  }
  if (minUniversities > maxTeamSize) {
    throw new RangeError(
      `minUniversities (${minUniversities}) không được lớn hơn maxTeamSize (${maxTeamSize}).`,
    );
  }
}
