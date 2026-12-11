"use client";
// Đồng hồ đếm ngược đồng bộ giờ máy chủ và đọc được bằng trình đọc màn hình
// (T-038; design-system.md §6, §10; 05-thiet-ke-ui.md §5.1):
// - Bù độ lệch đồng hồ máy khách dựa trên `serverTime`, giữ khớp kết xuất SSR lần đầu.
// - Dưới 72 giờ (cuộc thi) hoặc 60 giây cuối (phiên): sắc thái warning kèm biểu tượng đồng hồ + chữ "Còn …".
// - Phần tử `role="timer"` (mặc định `aria-live="off"`) chứa câu tiếng Việt đầy đủ đơn vị cho con trỏ đọc màn hình;
//   vùng `aria-live="polite"` riêng biệt chỉ cập nhật khi bước qua mốc (mỗi phút, 30 giây cuối, 10 giây cuối, hết giờ).
import { useEffect, useRef, useState } from "react";

import {
  computeRemainingPercent,
  computeRemainingSeconds,
  computeServerOffsetMs,
  describeCountdown,
  parseTimeMs,
  type CountdownMode,
  type CountdownTone,
  type TimeInput,
} from "./countdown";
import { cx } from "./cx";
import { Icon } from "./icons";

const TONE_CLASSES: Record<CountdownTone, string> = {
  normal: "bg-surface-sunken text-text",
  warning: "border border-warning-strong bg-warning-subtle text-warning",
  expired: "bg-surface-sunken text-muted",
};

export interface CountdownTimerProps {
  /** Mốc hết hạn từ máy chủ (ISO UTC, timestamp hoặc Date). */
  readonly deadline: TimeInput;
  /** Giờ máy chủ tại thời điểm tải dữ liệu để bù lệch đồng hồ máy khách. */
  readonly serverTime: TimeInput;
  readonly mode?: CountdownMode;
  /** Nhãn ngữ cảnh đọc cho trình đọc màn hình (ví dụ "Hạn đăng ký", "Phiên thảo luận"). */
  readonly label?: string;
  /** Hiển thị cả nhãn ngữ cảnh trên giao diện bên cạnh thời gian còn lại. */
  readonly showLabel?: boolean;
  readonly expiredLabel?: string;
  readonly warningThresholdSeconds?: number;
  /** Tổng thời lượng (giây) để vẽ thanh tiến trình hạn nộp siêu mảnh (design-system.md §10). */
  readonly totalDurationSeconds?: number;
  /** Callback gọi đúng một lần khi đồng hồ chạm 0. */
  readonly onExpire?: () => void;
  /** Chu kỳ cập nhật trên client (ms); đặt `0` nếu chỉ muốn hiển thị tĩnh. */
  readonly tickIntervalMs?: number;
  /**
   * Cho phép Tab tới đồng hồ để người dùng trình đọc màn hình chủ động nghe thời gian còn lại
   * (dùng cho đồng hồ phiên đang làm bài / thảo luận).
   */
  readonly focusable?: boolean;
  readonly className?: string;
}

export function CountdownTimer({
  deadline,
  serverTime,
  mode = "deadline",
  label,
  showLabel = false,
  expiredLabel,
  warningThresholdSeconds,
  totalDurationSeconds,
  onExpire,
  tickIntervalMs = 1000,
  focusable = false,
  className,
}: CountdownTimerProps) {
  const deadlineMs = parseTimeMs(deadline);
  const serverTimeMs = parseTimeMs(serverTime);
  const resetKey = `${deadlineMs}:${serverTimeMs}`;
  const initialRemaining = Math.max(0, Math.ceil((deadlineMs - serverTimeMs) / 1000));

  const [tickState, setTickState] = useState<{ readonly key: string; readonly remaining: number }>({
    key: resetKey,
    remaining: initialRemaining,
  });
  const remainingSeconds = tickState.key === resetKey ? tickState.remaining : initialRemaining;

  const onExpireRef = useRef(onExpire);
  const expiredNotifiedRef = useRef(initialRemaining <= 0);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    const mountedAtClientMs = Date.now();
    const serverOffsetMs = computeServerOffsetMs(serverTimeMs, mountedAtClientMs);
    const startRemaining = computeRemainingSeconds({
      deadlineMs,
      serverOffsetMs,
      clientNowMs: mountedAtClientMs,
    });
    expiredNotifiedRef.current = startRemaining <= 0;

    if (tickIntervalMs <= 0 || startRemaining <= 0) return undefined;

    const timerId = window.setInterval(() => {
      const next = computeRemainingSeconds({
        deadlineMs,
        serverOffsetMs,
        clientNowMs: Date.now(),
      });
      setTickState({ key: resetKey, remaining: next });
      if (next <= 0) {
        window.clearInterval(timerId);
        if (!expiredNotifiedRef.current) {
          expiredNotifiedRef.current = true;
          onExpireRef.current?.();
        }
      }
    }, tickIntervalMs);

    return () => {
      window.clearInterval(timerId);
    };
  }, [deadlineMs, resetKey, serverTimeMs, tickIntervalMs]);

  const snapshot = describeCountdown(remainingSeconds, {
    mode,
    warningThresholdSeconds,
    label,
    expiredLabel,
  });

  const deadlineIso = new Date(deadlineMs).toISOString();
  const progressPercent =
    totalDurationSeconds !== undefined
      ? computeRemainingPercent(snapshot.remainingSeconds, totalDurationSeconds)
      : null;

  return (
    <div
      data-tone={snapshot.tone}
      data-milestone={snapshot.milestoneKey}
      className={cx("inline-flex flex-col gap-1.5", className)}
    >
      <span
        role="timer"
        tabIndex={focusable ? 0 : undefined}
        className={cx(
          "inline-flex w-fit items-center gap-1.5 rounded-sm px-2.5 py-1 text-sm font-medium",
          TONE_CLASSES[snapshot.tone],
        )}
      >
        <span className="sr-only">{snapshot.spokenText}</span>
        <Icon
          name={snapshot.tone === "expired" ? "x" : "clock"}
          className={snapshot.tone === "warning" ? "text-warning-strong" : undefined}
        />
        {showLabel && label !== undefined && label.trim() !== "" && (
          <span aria-hidden="true">{label}:</span>
        )}
        <time dateTime={deadlineIso} aria-hidden="true" className="font-mono tabular-nums">
          {snapshot.visualText}
        </time>
      </span>
      {progressPercent !== null && (
        <span
          aria-hidden="true"
          className="block h-1 w-full overflow-hidden rounded-full bg-surface-sunken"
        >
          <span
            className={cx(
              "block h-full rounded-full transition-[width] duration-(--duration-base)",
              snapshot.tone === "warning"
                ? "bg-warning-strong"
                : snapshot.tone === "expired"
                  ? "bg-border"
                  : "bg-primary",
            )}
            style={{ width: `${progressPercent}%` }}
          />
        </span>
      )}
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {snapshot.milestoneAnnouncement}
      </span>
    </div>
  );
}
