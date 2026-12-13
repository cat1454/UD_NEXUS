// Adapter tạm thời cho QT3 trong apps/web/lib/teams (T-021), khớp đúng hợp đồng PR #211 (T-033).
// TODO(T-033): Sau khi PR #211 của @ntthuw merge vào develop, xóa file này và import trực tiếp
// `TEAM_ELIGIBILITY_REASONS`, `checkTeamEligibility` cùng các type từ `@ud-nexus/core`.

export const TEAM_ELIGIBILITY_STATUSES = ["RECRUITING", "ELIGIBLE"] as const;
export type TeamEligibilityStatus = (typeof TEAM_ELIGIBILITY_STATUSES)[number];

export const TEAM_ELIGIBILITY_REASONS = [
  "TEAM_TOO_SMALL",
  "TEAM_TOO_LARGE",
  "INSUFFICIENT_UNIVERSITIES",
] as const;
export type TeamEligibilityReason = (typeof TEAM_ELIGIBILITY_REASONS)[number];

export interface TeamEligibilityMember {
  readonly universityId: string;
  readonly leftAt?: Date | null;
}

export interface TeamEligibilityRules {
  readonly minTeamSize: number;
  readonly maxTeamSize: number;
  readonly minUniversities: number;
}

export interface TeamEligibilityResult {
  readonly eligible: boolean;
  readonly status: TeamEligibilityStatus;
  readonly memberCount: number;
  readonly universityCount: number;
  readonly teamSizeOk: boolean;
  readonly interSchoolOk: boolean;
  readonly hasOpenSlot: boolean;
  readonly reasons: readonly TeamEligibilityReason[];
}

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
    const universityId = member.universityId.trim();
    if (universityId !== "") universities.add(universityId);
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
      `minUniversities (${minUniversities}) không được vượt quá maxTeamSize (${maxTeamSize}).`,
    );
  }
}
