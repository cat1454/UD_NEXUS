// Quy tắc gia hạn nộp bài 24 giờ (QT7, B04, API-91). Hàm thuần: phía Web đọc vòng thi trong giao dịch
// đã khóa dòng rồi gọi vào đây.
import { ApiError } from "../api/errors";

export const EXTENSION_DURATION_MS = 24 * 60 * 60 * 1_000;
/** Chỉ được gia hạn tối đa chừng này sau hạn chót hiện tại (QT7). */
export const EXTENSION_GRACE_MS = 2 * 60 * 60 * 1_000;
/** Mỗi vòng gia hạn tối đa một lần (CHECK extension_count BETWEEN 0 AND 1). */
export const MAX_EXTENSIONS_PER_ROUND = 1;
export const EXTENSION_REASON_MIN_LENGTH = 10;
export const EXTENSION_REASON_MAX_LENGTH = 500;

export interface ExtensionRound {
  readonly status: string;
  readonly closedAt: Date | null;
  readonly submissionDeadline: Date;
  readonly extensionCount: number;
}

/**
 * Kiểm vòng có gia hạn được lúc `now` và trả hạn mới (hạn hiện tại cộng 24 giờ).
 * - Đã gia hạn rồi: 409 EXTENSION_ALREADY_USED (kiểm trước, vì thông tin này hữu ích hơn).
 * - Vòng chưa mở (UPCOMING) hoặc quá 2 giờ sau hạn chót: 409 CONFLICT.
 */
export function computeExtendedDeadline(round: ExtensionRound, now: Date): Date {
  if (round.extensionCount >= MAX_EXTENSIONS_PER_ROUND) {
    throw new ApiError("EXTENSION_ALREADY_USED");
  }
  if (round.status === "UPCOMING") {
    throw new ApiError("CONFLICT", { hint: "Vòng thi chưa mở nên chưa có hạn nộp để gia hạn." });
  }
  if (round.status !== "OPEN" && round.status !== "CLOSED") {
    throw new ApiError("CONFLICT", { hint: "Chỉ gia hạn vòng đang nhận bài hoặc vừa hết hạn." });
  }
  const deadlineMs = round.submissionDeadline.getTime();
  if (
    round.status === "CLOSED" &&
    (!round.closedAt || round.closedAt.getTime() < deadlineMs || round.closedAt > now)
  ) {
    throw new ApiError("CONFLICT", { hint: "Không xác nhận được vòng đóng do hết hạn." });
  }
  if (now.getTime() > deadlineMs + EXTENSION_GRACE_MS) {
    throw new ApiError("CONFLICT", {
      hint: "Chỉ được gia hạn trong vòng 2 giờ sau hạn chót.",
    });
  }
  return new Date(deadlineMs + EXTENSION_DURATION_MS);
}
