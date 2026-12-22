// Kiểu dùng chung giữa các phần của không gian soạn bài SC-10.
import type {
  SubmissionDetailResponse,
  TeamSpaceContextResponse,
} from "@/lib/submissions/api-client";

export type LoadState =
  | { readonly status: "loading" }
  | { readonly status: "not_found" }
  | {
      readonly status: "unavailable";
      readonly team: TeamSpaceContextResponse;
      readonly message: string;
      readonly hint: string;
    }
  | {
      readonly status: "error";
      readonly message: string;
      readonly hint: string;
      readonly correlationId?: string;
      readonly isUnauthenticated?: boolean;
    }
  | {
      readonly status: "ready";
      readonly team: TeamSpaceContextResponse;
      readonly submission: SubmissionDetailResponse;
    };

export type UtilityTab = "preflight" | "versions";

/** Lỗi hiển thị cho người dùng kèm hướng dẫn khắc phục. */
export interface WorkspaceError {
  readonly message: string;
  readonly hint: string;
  readonly correlationId?: string;
}

export interface RestoreFeedback {
  readonly tone: "info" | "warning" | "danger" | "success";
  readonly message: string;
  readonly hint?: string;
}
