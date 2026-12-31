"use client";
// Đồng hồ gọn cho pha thảo luận (8 phút) và pha lựa chọn (1 phút 30 giây): chữ "Còn 7:42" kèm thanh
// tiến độ mảnh. Chữ màu thường, 60 giây cuối chuyển màu cảnh báo và nhịp nhẹ 3 lần lúc vừa vào phút cuối
// (design-system.md §11: đồng hồ không dùng màu đỏ; tắt nhịp khi giảm chuyển động).
// Trình đọc màn hình đọc một câu đầy đủ qua tên của phần tử role="timer"; mốc báo riêng do nơi gọi đặt.
import { computeRemainingPercent } from "@/components/ui";
import { cx } from "@/components/ui/cx";

import { formatMmSs } from "./clock";

export const DROP_DISCUSSION_SECONDS = 8 * 60;
export const DROP_CHOICE_SECONDS = 90;
/** Ngưỡng cảnh báo của pha phiên ghép đội: 60 giây cuối. */
export const PHASE_WARNING_SECONDS = 60;

export type PhaseTone = "normal" | "warning" | "expired";

export function phaseTone(remainingSeconds: number): PhaseTone {
  if (remainingSeconds <= 0) return "expired";
  if (remainingSeconds <= PHASE_WARNING_SECONDS) return "warning";
  return "normal";
}

const CHIP_TONE: Record<PhaseTone, string> = {
  normal: "border-primary/30 bg-primary-subtle/40 text-primary-hover",
  warning: "border-warning-strong bg-warning-subtle text-warning",
  expired: "border-border bg-surface-sunken text-muted",
};

const BAR_TONE: Record<PhaseTone, string> = {
  normal: "bg-primary",
  warning: "bg-warning-strong",
  expired: "bg-muted",
};

export interface PhaseTimerProps {
  readonly remainingSeconds: number;
  readonly totalSeconds: number;
  /** Câu đầy đủ cho trình đọc màn hình, ví dụ "Còn 7 phút 42 giây để thảo luận." */
  readonly spokenText: string;
  readonly className?: string;
}

/** Chip đồng hồ đặt ở thanh trên dính. */
export function PhaseTimerChip({ remainingSeconds, spokenText, className }: PhaseTimerProps) {
  const tone = phaseTone(remainingSeconds);
  return (
    <div
      role="timer"
      tabIndex={0}
      aria-label={spokenText}
      data-tone={tone}
      className={cx(
        "inline-flex min-h-touch shrink-0 items-center gap-2 rounded-full border px-4 text-base font-semibold tabular-nums transition-colors duration-(--duration-base)",
        CHIP_TONE[tone],
        tone === "warning" && "ui-attention",
        className,
      )}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        className="size-4 shrink-0"
      >
        <circle cx="10" cy="10" r="7.5" />
        <path d="M10 6v4l2.75 1.75" />
      </svg>
      <span aria-hidden="true">
        {tone === "expired" ? "Hết giờ" : `Còn ${formatMmSs(remainingSeconds)}`}
      </span>
    </div>
  );
}

/** Thanh tiến độ mảnh chạy hết bề ngang thanh trên. */
export function PhaseTimerBar({
  remainingSeconds,
  totalSeconds,
  className,
}: Pick<PhaseTimerProps, "remainingSeconds" | "totalSeconds" | "className">) {
  const tone = phaseTone(remainingSeconds);
  const percent = computeRemainingPercent(remainingSeconds, totalSeconds);
  return (
    <span
      aria-hidden="true"
      className={cx(
        "ui-bar-track block h-1 w-full overflow-hidden rounded-full bg-surface-sunken",
        className,
      )}
    >
      <span
        className={cx(
          "ui-bar-fill block h-full rounded-full transition-[width] duration-1000 ease-linear motion-reduce:transition-none",
          BAR_TONE[tone],
        )}
        style={{ width: `${percent}%` }}
      />
    </span>
  );
}
