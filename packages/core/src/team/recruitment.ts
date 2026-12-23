// Quy tắc tin tuyển thành viên của đội (U05, T-423). Hàm thuần dùng chung cho API và giao diện.

export const TEAM_RECRUITMENT_DESCRIPTION_MAX_LENGTH = 500;

export const TEAM_RECRUITMENT_STATUSES = ["OPEN", "CLOSED"] as const;
export type TeamRecruitmentStatus = (typeof TEAM_RECRUITMENT_STATUSES)[number];

export const TEAM_RECRUITMENT_CLOSED_REASONS = [
  "CLOSED_BY_LEADER",
  "SLOTS_FILLED",
  "TEAM_FULL",
  "TEAM_WITHDRAWN",
  "REGISTRATION_CLOSED",
  "APPLY_DEADLINE_PASSED",
] as const;
export type TeamRecruitmentClosedReason = (typeof TEAM_RECRUITMENT_CLOSED_REASONS)[number];

export const TEAM_APPLICATION_MESSAGE_MAX_LENGTH = 500;

/** CANCELLED: người nộp đã vào một đội khác của cùng cuộc thi, hoặc đội nhận đơn đã rút. */
export const TEAM_APPLICATION_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "REJECTED",
  "WITHDRAWN",
  "CANCELLED",
] as const;
export type TeamApplicationStatus = (typeof TEAM_APPLICATION_STATUSES)[number];

export interface TeamRecruitmentSnapshot {
  readonly closedReason: string | null;
  readonly applyDeadline: Date;
  readonly teamStatus: string;
  readonly memberCount: number;
  readonly competition: {
    readonly status: string;
    readonly maxTeamSize: number;
    readonly registrationDeadline: Date;
  };
}

/**
 * Lý do tin không còn nhận đơn, hoặc `null` khi còn mở. Hạn đăng ký và hạn nhận đơn trôi qua mà không có
 * thao tác ghi nào, nên mọi nơi đọc tin phải dùng hàm này thay cho cột `status`.
 */
export function teamRecruitmentClosedReason(
  { closedReason, applyDeadline, teamStatus, memberCount, competition }: TeamRecruitmentSnapshot,
  now: Date,
): TeamRecruitmentClosedReason | null {
  const stored = TEAM_RECRUITMENT_CLOSED_REASONS.find((reason) => reason === closedReason);
  if (stored !== undefined) return stored;
  if (teamStatus === "WITHDRAWN") return "TEAM_WITHDRAWN";
  if (memberCount >= competition.maxTeamSize) return "TEAM_FULL";
  if (competition.status !== "PUBLISHED" || competition.registrationDeadline < now) {
    return "REGISTRATION_CLOSED";
  }
  return applyDeadline <= now ? "APPLY_DEADLINE_PASSED" : null;
}

export type TeamRecruitmentInputIssue = "SLOTS_EXCEED_OPEN_SEATS" | "DEADLINE_OUT_OF_RANGE";

/** Số người cần không vượt số chỗ còn lại; hạn nhận đơn nằm trong tương lai và không quá hạn đăng ký. */
export function checkTeamRecruitmentInput(
  input: { readonly slots: number; readonly applyDeadline: Date },
  limits: { readonly openSeats: number; readonly registrationDeadline: Date },
  now: Date,
): TeamRecruitmentInputIssue | null {
  if (input.slots > limits.openSeats) return "SLOTS_EXCEED_OPEN_SEATS";
  if (input.applyDeadline <= now || input.applyDeadline > limits.registrationDeadline) {
    return "DEADLINE_OUT_OF_RANGE";
  }
  return null;
}
