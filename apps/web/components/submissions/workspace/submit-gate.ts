// Điều kiện khóa nút kiểm tra và nút nộp bài của SC-10. Máy chủ vẫn là nơi quyết định cuối cùng.
import type { SubmissionStatus } from "@ud-nexus/core";

/** Lý do chờ khi bộ tệp đang đổi: danh sách tệp lúc này chưa chắc là danh sách sẽ được nộp. */
export function describePendingFileChange(input: {
  readonly uploading: boolean;
  readonly deleting: boolean;
}): string | null {
  if (input.uploading) return "Đang tải tệp lên, vui lòng chờ hoàn tất.";
  if (input.deleting) return "Đang xóa tệp, vui lòng chờ hoàn tất.";
  return null;
}

export interface SubmitGateInput {
  readonly isLeader: boolean;
  readonly teamStatus: string;
  readonly submissionStatus: SubmissionStatus;
  /** Lý do hồ sơ chỉ đọc (vòng đóng, quá hạn); `null` khi còn sửa và nộp được. */
  readonly closedReason: string | null;
  readonly pendingFileReason: string | null;
  readonly restoring: boolean;
  readonly savingDraft: boolean;
  readonly hasValidationErrors: boolean;
  readonly hasUnsavedChanges: boolean;
  readonly filesChangedAfterPreflight: boolean;
  readonly currentVersion: number;
  readonly preflight: { readonly passed: boolean; readonly checkedVersion: number } | null;
  readonly blockingCount: number;
}

/** Lý do chưa nộp chính thức được, `undefined` khi nộp được. Dùng chung cho nút và hộp xác nhận. */
export function resolveSubmitDisabledReason(input: SubmitGateInput): string | undefined {
  if (!input.isLeader) return "Chỉ Trưởng nhóm mới có quyền nộp bài chính thức.";
  if (input.teamStatus === "WITHDRAWN") return "Đội đã rút khỏi cuộc thi nên không thể nộp bài.";
  if (input.submissionStatus === "UNDER_REVIEW") {
    return "Hồ sơ đang trong giai đoạn xét duyệt/chấm điểm.";
  }
  if (input.submissionStatus === "LINK_FIX_REQUIRED") {
    return "Hồ sơ đang trong giai đoạn sửa đường dẫn lỗi.";
  }
  if (input.closedReason !== null) return input.closedReason;
  if (input.pendingFileReason !== null) return input.pendingFileReason;
  if (input.restoring) return "Đang khôi phục phiên bản, vui lòng chờ hoàn tất.";
  if (input.savingDraft) return "Đang lưu bản nháp, vui lòng chờ hoàn tất trước khi nộp.";
  if (input.hasValidationErrors) {
    return "Hãy sửa đường dẫn chưa đúng định dạng https:// trước khi nộp.";
  }
  if (input.hasUnsavedChanges) {
    return "Lưu thay đổi hiện tại trước khi xác nhận nộp bài chính thức.";
  }
  if (input.preflight !== null) {
    if (input.filesChangedAfterPreflight) {
      return `Tệp đính kèm đã thay đổi sau lần kiểm tra bản #${input.preflight.checkedVersion}. Hãy kiểm tra lại trước khi nộp.`;
    }
    if (input.preflight.checkedVersion !== input.currentVersion) {
      return `Nội dung đã thay đổi sau lần kiểm tra bản #${input.preflight.checkedVersion}. Hãy kiểm tra lại trước khi nộp.`;
    }
    if (!input.preflight.passed) {
      return `Còn ${input.blockingCount} mục chưa đạt yêu cầu trước khi nộp.`;
    }
  }
  return undefined;
}

/** Hạn đã qua tính theo giờ máy chủ lúc dựng trang; mốc hỏng thì để máy chủ quyết định. */
export function isDeadlinePassed(deadlineIso: string, serverNowIso: string): boolean {
  const deadline = Date.parse(deadlineIso);
  const now = Date.parse(serverNowIso);
  return Number.isFinite(deadline) && Number.isFinite(now) && now >= deadline;
}
