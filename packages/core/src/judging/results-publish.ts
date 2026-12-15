// Quy tắc công bố kết quả theo vòng (B09, QT10, T-065): hàm thuần, nơi gọi tự đọc và ghi CSDL.
import { ApiError } from "../api/errors";

export interface PublishRequestState {
  /** `rounds.results_published_at`. */
  readonly resultsPublishedAt: Date | null;
  /** Số dòng `competition_results` STAGED của vòng. */
  readonly stagedCount: number;
  /** `publishAt` BTC gửi lên; vắng mặt là công bố ngay. */
  readonly publishAt: Date | null;
  readonly now: Date;
}

export type PublishDecision =
  { readonly kind: "PUBLISH_NOW" } | { readonly kind: "SCHEDULE"; readonly publishAt: Date };

/**
 * API-104: vòng đã công bố thì RESULTS_ALREADY_PUBLISHED, chưa có dự thảo thì CONFLICT, giờ hẹn không
 * ở tương lai thì VALIDATION_ERROR (không âm thầm đổi thành công bố ngay).
 */
export function decidePublishRequest(state: PublishRequestState): PublishDecision {
  if (state.resultsPublishedAt !== null) throw new ApiError("RESULTS_ALREADY_PUBLISHED");
  if (state.stagedCount === 0) {
    throw new ApiError("CONFLICT", {
      message: "Vòng thi chưa có kết quả dự thảo để công bố.",
      hint: "Lưu Kết quả Dự thảo trước khi công bố.",
    });
  }
  if (state.publishAt === null) return { kind: "PUBLISH_NOW" };
  if (Number.isNaN(state.publishAt.getTime()) || state.publishAt.getTime() <= state.now.getTime()) {
    throw new ApiError("VALIDATION_ERROR", {
      hint: "publishAt phải là thời điểm ở tương lai.",
      details: {
        fields: [{ location: "body", field: "publishAt", message: "Giờ hẹn phải ở tương lai." }],
      },
    });
  }
  return { kind: "SCHEDULE", publishAt: state.publishAt };
}

export interface DuePublishState {
  readonly resultsPublishedAt: Date | null;
  /** `rounds.results_publish_at`; null khi chưa hẹn hoặc đã hủy hẹn. */
  readonly resultsPublishAt: Date | null;
  readonly stagedCount: number;
  readonly now: Date;
}

export type DuePublishDecision =
  | { readonly kind: "PUBLISH" }
  | { readonly kind: "ALREADY_PUBLISHED" }
  | { readonly kind: "NOT_SCHEDULED" }
  | { readonly kind: "NOT_DUE"; readonly runAt: Date }
  | { readonly kind: "NOTHING_STAGED" };

/**
 * Quyết định của Worker khi job hẹn giờ chạy. Job chỉ là tín hiệu: mọi trường hợp job cũ, đổi giờ,
 * chạy lặp đều rơi vào một nhánh không công bố, nên đúng một lần chuyển trạng thái.
 */
export function decideDuePublish(state: DuePublishState): DuePublishDecision {
  if (state.resultsPublishedAt !== null) return { kind: "ALREADY_PUBLISHED" };
  if (state.resultsPublishAt === null) return { kind: "NOT_SCHEDULED" };
  if (state.resultsPublishAt.getTime() > state.now.getTime()) {
    return { kind: "NOT_DUE", runAt: state.resultsPublishAt };
  }
  if (state.stagedCount === 0) return { kind: "NOTHING_STAGED" };
  return { kind: "PUBLISH" };
}
