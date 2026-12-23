// Giới hạn sự kiện của một kết nối (T-502, ADR-50). Đếm trong bộ nhớ vì một kết nối chỉ thuộc một tiến
// trình; chặn trước khi tra phiên và CSDL, nên gửi dồn không tạo thêm truy vấn.
const MS_PER_SECOND = 1000;

/** 20 sự kiện mỗi 10 giây cho mỗi kết nối; tin nhắn còn chịu ngưỡng 1 tin/giây riêng. */
export const EVENT_LIMIT = 20;
export const EVENT_WINDOW_MS = 10_000;

export type EventLimitResult =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly retryAfterSeconds: number;
      /** Lần vượt đầu tiên của cửa sổ; chỉ lần này được ghi log để log không bị dồn theo. */
      readonly isFirstRejection: boolean;
    };

/** Bộ đếm cửa sổ cố định cho một kết nối. `nowMs` phải là đồng hồ đơn điệu. */
export function createEventLimiter(
  nowMs: () => number = () => performance.now(),
): () => EventLimitResult {
  let windowStart = nowMs();
  let count = 0;
  return () => {
    const now = nowMs();
    if (now - windowStart >= EVENT_WINDOW_MS) {
      windowStart = now;
      count = 0;
    }
    count += 1;
    if (count <= EVENT_LIMIT) return { allowed: true };
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((windowStart + EVENT_WINDOW_MS - now) / MS_PER_SECOND),
      isFirstRejection: count === EVENT_LIMIT + 1,
    };
  };
}
