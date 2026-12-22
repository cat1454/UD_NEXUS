// Diễn giải lỗi khi lưu bản nháp (API-29) thành trạng thái hiển thị và việc cần làm tiếp.
import {
  extractFieldLockErrorDetails,
  extractRetryAfterSeconds,
  extractVersionConflictDetails,
  isSubmissionApiClientError,
  type ActiveFieldLockItem,
} from "@/lib/submissions/api-client";
import { getFieldDisplayLabel, type SaveUiState } from "@/lib/submissions/workspace-model";

export type SaveFailure = { readonly uiState: SaveUiState } & (
  | {
      readonly kind: "message" | "session_expired" | "deadline_passed" | "version_limit_reached";
    }
  | { readonly kind: "rate_limited"; readonly retryAfterSeconds: number }
  /** `snapshotPreserved`: máy chủ đã giữ nội dung vừa gửi trong bản khôi phục. */
  | { readonly kind: "conflict"; readonly snapshotPreserved: boolean }
  | {
      readonly kind: "field_locked";
      readonly lock: ActiveFieldLockItem | null;
      readonly notice: string | null;
    }
);

interface SaveFailureContext {
  readonly serverVersion: number;
  readonly isOffline: boolean;
}

export function resolveSaveFailure(
  error: unknown,
  { serverVersion, isOffline }: SaveFailureContext,
): SaveFailure {
  if (!isSubmissionApiClientError(error)) {
    return {
      kind: "message",
      uiState: {
        phase: "error",
        message: "Không thể lưu bản nháp lúc này.",
        hint: "Bản nháp đã được giữ cục bộ trên trình duyệt. Thử lại sau ít giây.",
      },
    };
  }

  const { message, hint, errorCode, statusCode } = error;
  const uiState: SaveUiState = { phase: "error", message, hint };

  if (errorCode === "UNAUTHENTICATED") {
    return {
      kind: "session_expired",
      uiState: {
        phase: "error",
        message,
        hint: "Đăng nhập lại để đồng bộ; nội dung của bạn vẫn được giữ cục bộ trên trình duyệt.",
      },
    };
  }
  if (errorCode === "RATE_LIMITED" || statusCode === 429) {
    const retryAfterSeconds = extractRetryAfterSeconds(error, 10);
    return {
      kind: "rate_limited",
      retryAfterSeconds,
      uiState: { phase: "rate_limited", retryAfterSeconds },
    };
  }
  if (statusCode === 413 || errorCode === "PAYLOAD_TOO_LARGE") {
    return { kind: "message", uiState: { phase: "payload_too_large", message } };
  }
  if (errorCode === "VERSION_LIMIT_REACHED") {
    return {
      kind: "version_limit_reached",
      uiState: { phase: "version_limit_reached", message, hint },
    };
  }
  if (errorCode === "VERSION_CONFLICT") {
    const details = extractVersionConflictDetails(error);
    const currentVersion = details?.currentVersion ?? serverVersion;
    return {
      kind: "conflict",
      snapshotPreserved: details !== null,
      uiState: {
        phase: "conflict",
        currentVersion,
        recoveryVersion: details?.recoveryVersion ?? currentVersion + 1,
      },
    };
  }
  if (errorCode === "FIELD_LOCKED") {
    const lock = extractFieldLockErrorDetails(error);
    const notice =
      lock === null
        ? null
        : `Không thể lưu vì trường "${getFieldDisplayLabel(lock.fieldKey)}" đang được ${lock.lockedBy} chỉnh sửa. Chờ khóa hết hạn (tối đa 60 giây) rồi thử lại.`;
    return { kind: "field_locked", lock, notice, uiState };
  }
  if (errorCode === "DEADLINE_PASSED") return { kind: "deadline_passed", uiState };
  if (error.isNetworkError || isOffline) return { kind: "message", uiState: { phase: "offline" } };
  return { kind: "message", uiState };
}
