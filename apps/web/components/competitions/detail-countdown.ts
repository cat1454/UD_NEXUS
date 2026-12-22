// Lập lịch đếm ngược hạn đăng ký cho SC-02 (T-042), đồng bộ giờ máy chủ.
// `serverOffsetMs` được tính đúng 1 lần khi nhận dữ liệu API-17 và truyền vào đây; hàm này không bao giờ
// tự tính lại độ lệch nên mount lại thành phần con hoặc mở/đóng hộp thoại không làm tua ngược đồng hồ.
import { computeRemainingSeconds, DEADLINE_WARNING_SECONDS } from "@/components/ui/countdown";

/** Từ mốc này trở xuống (giây) đồng hồ cập nhật mỗi 1 giây tới 0. */
export const CRITICAL_SECONDS = 60;

/** Ngưỡng đổi trạng thái đáng kể: giây còn lại đổi sang `259_199` thì bật cảnh báo (`< 72 giờ`). */
const WARNING_ENTER_SECONDS = DEADLINE_WARNING_SECONDS - 1;

/**
 * Khoảng chờ (ms) tới lần cập nhật hiển thị kế tiếp, hoặc `null` khi đã hết hạn.
 * - `<= 60s`: mỗi giây một lần, kể cả bước cuối về `0s` đúng mốc hạn.
 * - `> 60s`: theo phút, nhưng luôn dừng đúng ở `259_199s` (bắt đầu cảnh báo) và `60s` (bắt đầu khẩn cấp).
 */
export function computeNextCountdownDelayMs(remainingMs: number): number | null {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return null;

  const currentSecond = Math.ceil(remainingMs / 1000);
  const previousSecond = currentSecond - 1;
  let targetSecond = previousSecond;

  if (currentSecond > CRITICAL_SECONDS) {
    // Giây lớn nhất <= previousSecond sao cho phần phút đổi (giá trị chia 60 dư 59).
    const minuteBoundary = previousSecond - ((previousSecond + 1) % 60);
    targetSecond = Math.max(minuteBoundary, CRITICAL_SECONDS);
    if (currentSecond > WARNING_ENTER_SECONDS && WARNING_ENTER_SECONDS >= targetSecond) {
      targetSecond = WARNING_ENTER_SECONDS;
    }
  }

  return Math.max(1, remainingMs - targetSecond * 1000);
}

export interface DeadlineCountdownParams {
  readonly deadlineMs: number;
  /** Độ lệch cố định = giờ máy chủ − giờ máy khách tại thời điểm nhận dữ liệu. */
  readonly serverOffsetMs: number;
  readonly onTick: (remainingSeconds: number) => void;
}

/** Lập lịch `setTimeout` động; trả về hàm hủy. Không gọi mạng và không đọc lại giờ máy chủ. */
export function startDeadlineCountdown({
  deadlineMs,
  serverOffsetMs,
  onTick,
}: DeadlineCountdownParams): () => void {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let cancelled = false;

  const schedule = (isTick: boolean) => {
    if (cancelled) return;
    const clientNowMs = Date.now();
    if (isTick) {
      onTick(computeRemainingSeconds({ deadlineMs, serverOffsetMs, clientNowMs }));
    }
    const delayMs = computeNextCountdownDelayMs(deadlineMs - (clientNowMs + serverOffsetMs));
    if (delayMs !== null) {
      timeoutId = globalThis.setTimeout(() => schedule(true), delayMs);
    }
  };

  schedule(false);

  return () => {
    cancelled = true;
    if (timeoutId !== undefined) globalThis.clearTimeout(timeoutId);
  };
}

/** Độ lệch giờ máy chủ từ header `Date` của phản hồi; `0` khi thiếu hoặc không hợp lệ. */
export function resolveServerOffsetMs(dateHeader: string | null, clientNowMs: number): number {
  if (dateHeader === null) return 0;
  const serverMs = Date.parse(dateHeader);
  return Number.isFinite(serverMs) ? serverMs - clientNowMs : 0;
}
