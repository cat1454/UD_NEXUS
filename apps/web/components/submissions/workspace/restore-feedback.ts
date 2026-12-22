// Thông báo khi không khôi phục được phiên bản cũ (API-33).
import {
  extractFieldLockErrorDetails,
  extractRetryAfterSeconds,
  isSubmissionApiClientError,
  type ActiveFieldLockItem,
} from "@/lib/submissions/api-client";
import type { SaveUiState } from "@/lib/submissions/workspace-model";

import type { RestoreFeedback } from "./types";

/** Lý do chưa gọi API-33: nội dung đang soạn chưa được máy chủ giữ lại. */
export function describeBlockedRestore(phase: SaveUiState["phase"]): RestoreFeedback {
  if (phase === "conflict") {
    return {
      tone: "warning",
      message:
        "Chưa thể khôi phục phiên bản vì bạn có chỉnh sửa mới hơn bản khôi phục trên máy chủ.",
      hint: "Bản khôi phục trên máy chủ chỉ lưu nội dung trước khi phát sinh xung đột. Nội dung bạn vừa sửa vẫn được giữ nguyên trên trình duyệt (kể cả khi tải lại trang).",
    };
  }
  if (phase === "version_limit_reached") {
    return {
      tone: "warning",
      message: "Chưa thể khôi phục phiên bản khi thay đổi hiện tại chưa lưu được lên máy chủ.",
      hint: "Hồ sơ đã đạt giới hạn phiên bản nên không thể lưu mốc dự phòng trước khi khôi phục. Nội dung bạn vừa sửa vẫn được giữ nguyên trên trình duyệt (kể cả khi tải lại trang).",
    };
  }
  return {
    tone: "warning",
    message: "Chưa thể lưu thay đổi hiện tại trước khi khôi phục.",
    hint: "Nội dung đang soạn vẫn được giữ nguyên trên trình duyệt. Kiểm tra lại thông báo lỗi ở vùng soạn thảo trước khi thử khôi phục lại.",
  };
}

export type RestoreFailure = { readonly feedback: RestoreFeedback } & (
  | { readonly kind: "message" | "session_expired" | "deadline_passed" | "version_missing" }
  | { readonly kind: "field_locked"; readonly lock: ActiveFieldLockItem | null }
);

export function resolveRestoreFailure(error: unknown, version: number): RestoreFailure {
  if (!isSubmissionApiClientError(error)) {
    return {
      kind: "message",
      feedback: {
        tone: "danger",
        message: "Không thể khôi phục phiên bản lúc này.",
        hint: "Thử lại sau ít giây.",
      },
    };
  }

  const { message, hint, errorCode, statusCode } = error;
  const feedback: RestoreFeedback = { tone: "danger", message, hint };

  if (errorCode === "UNAUTHENTICATED") return { kind: "session_expired", feedback };
  if (errorCode === "VERSION_LIMIT_REACHED") {
    // PR #284 (T-112): chạm trần 200 bản MANUAL -> giữ nguyên bản cục bộ, không xóa lịch sử.
    return {
      kind: "message",
      feedback: {
        tone: "warning",
        message,
        hint: "Hồ sơ đã chạm giới hạn 200 bản lưu thủ công nên không thể tạo mốc khôi phục mới. Nội dung hiện tại trên trình duyệt vẫn được giữ nguyên.",
      },
    };
  }
  if (statusCode === 404 || errorCode === "NOT_FOUND") {
    return {
      kind: "version_missing",
      feedback: {
        tone: "warning",
        message: `Phiên bản #${version} không còn trong lịch sử lưu trữ.`,
        hint: "Hệ thống chỉ giữ 200 bản tự lưu gần nhất. Danh sách phiên bản đang được tải lại.",
      },
    };
  }
  if (statusCode === 429 || errorCode === "RATE_LIMITED") {
    const retryAfter = extractRetryAfterSeconds(error, 15);
    return {
      kind: "message",
      feedback: {
        tone: "warning",
        message: `Thao tác khôi phục quá nhanh. Thử lại sau ${retryAfter} giây.`,
      },
    };
  }
  if (errorCode === "FIELD_LOCKED") {
    return {
      kind: "field_locked",
      lock: extractFieldLockErrorDetails(error),
      feedback: { tone: "warning", message, hint },
    };
  }
  if (errorCode === "DEADLINE_PASSED") return { kind: "deadline_passed", feedback };
  return { kind: "message", feedback };
}
