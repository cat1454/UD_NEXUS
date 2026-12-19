// Ba nhóm giám sát đội của BTC (B03, QT3, API-89, API-90). Hàm thuần, không chồng nhau: mỗi đội chưa
// rút lui thuộc đúng một nhóm theo thứ tự ưu tiên bên dưới.
import {
  checkTeamEligibility,
  type TeamEligibilityMember,
  type TeamEligibilityResult,
  type TeamEligibilityRules,
} from "./eligibility";

export const TEAM_MONITOR_GROUPS = [
  "DRAFT_NOT_SUBMITTED",
  "NOT_INTER_SCHOOL",
  "SUBMITTED",
] as const;
export type TeamMonitorGroup = (typeof TEAM_MONITOR_GROUPS)[number];

/** Trạng thái bài nộp chính thức đã được nhận: không còn là nháp và không đang chờ sửa liên kết. */
const VALID_SUBMISSION_STATUSES: readonly string[] = ["SUBMITTED", "UNDER_REVIEW"];

export interface TeamMonitorClassification {
  readonly group: TeamMonitorGroup;
  readonly eligibility: TeamEligibilityResult;
}

/**
 * Phân nhóm một đội ở một vòng:
 * 1. `NOT_INTER_SCHOOL`: chưa đạt QT3 (thiếu hoặc thừa thành viên, hoặc chưa đủ số trường), bất kể bài nộp.
 * 2. `SUBMITTED`: đạt QT3 và bài nộp của vòng là SUBMITTED hoặc UNDER_REVIEW.
 * 3. `DRAFT_NOT_SUBMITTED`: đạt QT3 nhưng chưa có bài nộp, còn DRAFT hoặc LINK_FIX_REQUIRED.
 * `submissionStatus` là null khi đội chưa có bản ghi bài nộp ở vòng đó.
 */
export function classifyTeamForMonitoring(
  members: readonly TeamEligibilityMember[],
  rules: TeamEligibilityRules,
  submissionStatus: string | null,
): TeamMonitorClassification {
  const eligibility = checkTeamEligibility(members, rules);
  if (!eligibility.eligible) return { group: "NOT_INTER_SCHOOL", eligibility };
  if (submissionStatus !== null && VALID_SUBMISSION_STATUSES.includes(submissionStatus)) {
    return { group: "SUBMITTED", eligibility };
  }
  return { group: "DRAFT_NOT_SUBMITTED", eligibility };
}
