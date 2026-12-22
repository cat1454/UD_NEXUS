// Trạng thái bài của đội cho cột Hạn chót trên Bảng tin (U07, U08, T-368).

export const SUBMISSION_DEADLINE_STATES = [
  "NOT_STARTED",
  "DRAFT",
  "SUBMITTED",
  "LINK_FIX_REQUIRED",
] as const;
export type SubmissionDeadlineState = (typeof SUBMISSION_DEADLINE_STATES)[number];

/** Số hạn tối đa trả một lần, đủ cho cột bên của Bảng tin. */
export const SUBMISSION_DEADLINES_MAX = 20;

/**
 * Gộp trạng thái hồ sơ (`submissions.status`, `null` khi đội chưa tạo hồ sơ) thành nhãn người dùng hiểu:
 * chưa nộp, bản nháp, đã nộp, hoặc cần sửa liên kết (BTC trả về để Trưởng nhóm sửa trước khi chấm).
 */
export function submissionDeadlineState(status: string | null): SubmissionDeadlineState {
  switch (status) {
    case null:
      return "NOT_STARTED";
    case "DRAFT":
      return "DRAFT";
    case "LINK_FIX_REQUIRED":
      return "LINK_FIX_REQUIRED";
    case "SUBMITTED":
    case "UNDER_REVIEW":
      return "SUBMITTED";
    default:
      throw new RangeError(`Trạng thái hồ sơ không hợp lệ: ${status}`);
  }
}
