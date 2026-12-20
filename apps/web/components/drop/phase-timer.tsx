"use client";
// Đồng hồ gọn cho pha thảo luận (8 phút) và pha lựa chọn (1 phút 30 giây): chữ "Còn 7:42" kèm thanh
// tiến độ mảnh. Còn 2 phút chuyển vàng, còn 1 phút chuyển đỏ và nhịp nhẹ (tắt khi giảm chuyển động).
// Trình đọc màn hình đọc một câu đầy đủ qua tên của phần tử role="timer"; mốc báo riêng do nơi gọi đặt.
import { computeRemainingPercent } from "@/components/ui";
import { cx } from "@/components/ui/cx";

import { formatMmSs } from "./clock";

export const DROP_DISCUSSION_SECONDS = 8 * 60;
export const DROP_CHOICE_SECONDS = 90;
export const PHASE_WARNING_SECONDS = 120;
export const PHASE_DANGER_SECONDS = 60;

export type PhaseTone = "normal" | "warning" | "danger" | "expired";

export function phaseTone(remainingSeconds: number): PhaseTone {
  if (remainingSeconds <= 0) return "expired";
  if (remainingSeconds <= PHASE_DANGER_SECONDS) return "danger";
  if (remainingSeconds <= PHASE_WARNING_SECONDS) return "warning";
  return "normal";
}

const CHIP_TONE: Record<PhaseTone, string> = {
  normal: "border-border bg-surface text-text",
  warning: "border-warning-strong bg-warning-subtle text-warning",
  danger: "border-danger bg-danger-subtle text-danger",
  expired: "border-border bg-surface-sunken text-muted",
};

const BAR_TONE: Record<PhaseTone, string> = {
  normal: "bg-primary",
  warning: "bg-warning-strong",
  danger: "bg-danger",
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
        "inline-flex min-h-touch shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-base font-semibold tabular-nums transition-colors duration-(--duration-base)",
        CHIP_TONE[tone],
        tone === "danger" && "ui-attention",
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
      className={cx("block h-1 w-full overflow-hidden rounded-full bg-surface-sunken", className)}
    >
      <span
        className={cx(
          "block h-full rounded-full transition-[width] duration-1000 ease-linear motion-reduce:transition-none",
          BAR_TONE[tone],
        )}
        style={{ width: `${percent}%` }}
      />
    </span>
  );
}
