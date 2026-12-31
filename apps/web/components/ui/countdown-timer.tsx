"use client";
// Đồng hồ đếm ngược đồng bộ giờ máy chủ và đọc được bằng trình đọc màn hình
// (T-038; design-system.md §6, §7, §10; 05-thiet-ke-ui.md §5.1):
// - Bù độ lệch đồng hồ máy khách dựa trên `serverTime`, giữ khớp kết xuất SSR lần đầu.
// - 4 trạng thái rõ nét (màu nền + biểu tượng + chữ, không chỉ dựa vào màu):
//   + normal: thẻ trắng, ô số & huy hiệu nền xám (`bg-surface-sunken`).
//   + warning (< 72 giờ): viền & ô số nền vàng cam (`bg-warning-subtle`, chữ `text-warning`), icon cảnh báo.
//   + critical (60 giây cuối): viền & huy hiệu nền đỏ (`bg-danger-subtle`, chữ `text-danger`) kèm vòng tiến độ tròn co dần (tắt hiệu ứng khi `prefers-reduced-motion`).
//   + expired: làm mờ thẻ bằng nền chìm `bg-surface-sunken`, huy hiệu "Đã hết hạn"/"Đã hết giờ" và nút hành động tiếp theo tùy chọn.
// - Phần tử `role="timer"` chứa câu tiếng Việt đầy đủ đơn vị cho trình đọc màn hình; vùng `aria-live="polite"` riêng chỉ cập nhật khi bước qua mốc.
import { useEffect, useRef, useState, type ReactNode } from "react";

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
import { hasContent } from "./has-content";
import { Icon, type IconName } from "./icons";

const RING_RADIUS = 36;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const CARD_TONE_CLASSES: Record<CountdownTone, string> = {
  normal: "border-border bg-surface text-text shadow-sm",
  warning: "border-warning-strong bg-surface text-text shadow-sm",
  critical: "border-danger bg-surface text-text shadow-sm",
  expired: "border-border bg-surface-sunken text-muted",
};

const BADGE_TONE_CLASSES: Record<CountdownTone, string> = {
  normal: "bg-surface-sunken text-muted",
  warning: "bg-warning-subtle text-warning",
  critical: "bg-danger-subtle text-danger",
  expired: "bg-surface text-muted",
};

const HEADER_LABEL_TONE_CLASSES: Record<CountdownTone, string> = {
  normal: "text-muted",
  warning: "text-warning",
  critical: "text-danger",
  expired: "text-muted",
};

function resolveDefaultHeaderIcon(tone: CountdownTone, mode: CountdownMode): IconName {
  if (tone === "expired") return "lock";
  if (tone === "warning") return "alert";
  if (mode === "session") return "chat";
  return "calendar";
}

export interface CountdownTimerProps {
  /** Mốc hết hạn từ máy chủ (ISO UTC, timestamp hoặc Date). */
  readonly deadline: TimeInput;
  /** Giờ máy chủ tại thời điểm tải dữ liệu để bù lệch đồng hồ máy khách. */
  readonly serverTime: TimeInput;
  readonly mode?: CountdownMode;
  /** Nhãn ngữ cảnh hiển thị ở đầu thẻ và đọc cho trình đọc màn hình (ví dụ "Hạn đăng ký", "Phiên thảo luận"). */
  readonly label?: string;
  /** Ẩn dòng tiêu đề trên thẻ khi nơi gọi đã tự đặt tiêu đề bên ngoài (mặc định `true` khi có `label`). */
  readonly showLabel?: boolean;
  /** Ghi đè biểu tượng ở góc trái tiêu đề thẻ. */
  readonly icon?: IconName;
  /** Ghi đè nhãn huy hiệu trạng thái ở góc phải tiêu đề thẻ. */
  readonly statusLabel?: string;
  readonly expiredLabel?: string;
  /** Ghi chú ngắn hiển thị khi đã hết hạn / hết giờ (ví dụ hướng dẫn bước tiếp theo). */
  readonly expiredDescription?: ReactNode;
  readonly warningThresholdSeconds?: number;
  readonly criticalThresholdSeconds?: number;
  /** Tổng thời lượng (giây) để vẽ thanh tiến trình hạn nộp bên dưới các ô số (design-system.md §10). */
  readonly totalDurationSeconds?: number;
  /** Hành động tiếp theo hoặc nút điều khiển đi kèm (ví dụ nút "Xem kết quả" khi hết hạn, "Chạy lại 60 giây"). */
  readonly action?: ReactNode;
  /** Callback gọi đúng một lần khi đồng hồ chạm 0. */
  readonly onExpire?: () => void;
  /** Chu kỳ cập nhật trên client (ms); đặt `0` nếu chỉ muốn hiển thị tĩnh. */
  readonly tickIntervalMs?: number;
  /**
   * Cho phép Tab tới đồng hồ để người dùng trình đọc màn hình chủ động nghe thời gian còn lại
   * (dùng cho đồng hồ phiên đang làm bài / thảo luận).
   */
  readonly focusable?: boolean;
  /** Còn xa hạn thì thu về một hàng; từ mức cảnh báo trở đi vẫn hiện thẻ đầy đủ. */
  readonly compact?: boolean;
  readonly className?: string;
}

export function CountdownTimer({
  deadline,
  serverTime,
  mode = "deadline",
  label,
  showLabel = true,
  icon,
  statusLabel,
  expiredLabel,
  expiredDescription,
  warningThresholdSeconds,
  criticalThresholdSeconds,
  totalDurationSeconds,
  action,
  onExpire,
  tickIntervalMs = 1000,
  focusable = false,
  compact = false,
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
    criticalThresholdSeconds,
    label,
    expiredLabel,
  });

  const deadlineIso = new Date(deadlineMs).toISOString();
  const progressPercent =
    totalDurationSeconds !== undefined &&
    (snapshot.tone === "normal" || snapshot.tone === "warning")
      ? computeRemainingPercent(snapshot.remainingSeconds, totalDurationSeconds)
      : null;

  const trimmedLabel = label?.trim() ?? "";
  const resolvedBadgeText = statusLabel?.trim() || snapshot.statusLabel;
  const resolvedHeaderIcon = icon ?? resolveDefaultHeaderIcon(snapshot.tone, mode);
  const showAction = hasContent(action);
  const showExpiredDescription = hasContent(expiredDescription);

  const ringFraction =
    snapshot.criticalMaxSeconds > 0
      ? Math.min(1, Math.max(0, snapshot.remainingSeconds / snapshot.criticalMaxSeconds))
      : 0;
  const ringDashOffset = Number((RING_CIRCUMFERENCE * (1 - ringFraction)).toFixed(2));

  const isOneLine = compact && snapshot.tone === "normal" && !showAction;
  const isCriticalSideBySide = snapshot.tone === "critical" && showAction;

  if (isOneLine) {
    return (
      <div
        data-tone={snapshot.tone}
        data-milestone={snapshot.milestoneKey}
        className={cx(
          "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border px-4 py-3 text-sm",
          CARD_TONE_CLASSES[snapshot.tone],
          className,
        )}
      >
        <span aria-hidden="true" className="inline-flex items-center gap-2 font-medium text-muted">
          <Icon name={resolvedHeaderIcon} />
          {trimmedLabel}
        </span>
        <div role="timer" tabIndex={focusable ? 0 : undefined} className="rounded-md">
          <span className="sr-only">{snapshot.spokenText}</span>
          <time
            dateTime={deadlineIso}
            aria-hidden="true"
            className="font-semibold text-text tabular-nums"
          >
            {snapshot.visualText}
          </time>
        </div>
      </div>
    );
  }

  return (
    <div
      data-tone={snapshot.tone}
      data-milestone={snapshot.milestoneKey}
      className={cx(
        "rounded-lg border p-5 transition-colors duration-(--duration-base)",
        isCriticalSideBySide
          ? "grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-5 gap-y-3"
          : "flex flex-col gap-4",
        CARD_TONE_CLASSES[snapshot.tone],
        className,
      )}
    >
      <div
        aria-hidden="true"
        className={cx(
          "flex flex-wrap items-center justify-between gap-2",
          isCriticalSideBySide && "col-span-full",
        )}
      >
        {showLabel && trimmedLabel !== "" ? (
          <span
            className={cx(
              "inline-flex items-center gap-2 text-sm font-medium",
              HEADER_LABEL_TONE_CLASSES[snapshot.tone],
            )}
          >
            <Icon
              name={resolvedHeaderIcon}
              className={snapshot.tone === "warning" ? "text-warning-strong" : undefined}
            />
            <span>{trimmedLabel}</span>
          </span>
        ) : (
          <span />
        )}

        <span
          data-countdown-badge=""
          className={cx(
            "inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium",
            BADGE_TONE_CLASSES[snapshot.tone],
          )}
        >
          <Icon
            name={snapshot.tone === "expired" ? "x" : "clock"}
            className={cx(
              "size-3.5",
              snapshot.tone === "warning" && "text-warning-strong",
              snapshot.tone === "critical" && "text-danger",
            )}
          />
          <span>{resolvedBadgeText}</span>
        </span>
      </div>

      {/* Giữ nguyên vị trí phần tử role="timer" qua mọi trạng thái để không mất focus bàn phím khi đếm về 0. */}
      <div
        role="timer"
        tabIndex={focusable ? 0 : undefined}
        className={cx(
          "rounded-md",
          snapshot.tone === "critical" ? "flex w-fit flex-col gap-2" : "flex flex-col gap-3",
        )}
      >
        <span className="sr-only">{snapshot.spokenText}</span>

        {snapshot.tone !== "expired" && (
          <span
            aria-hidden="true"
            className={cx(
              "inline-flex items-center gap-1.5 text-sm font-medium",
              snapshot.tone === "warning"
                ? "text-warning"
                : snapshot.tone === "critical"
                  ? "text-danger"
                  : "text-text",
            )}
          >
            <Icon
              name="clock"
              className={
                snapshot.tone === "warning"
                  ? "text-warning-strong"
                  : snapshot.tone === "critical"
                    ? "text-danger"
                    : "text-muted"
              }
            />
            <span>Còn</span>
          </span>
        )}

        {(snapshot.tone === "normal" || snapshot.tone === "warning") && (
          <>
            <time
              dateTime={deadlineIso}
              aria-hidden="true"
              className={cx(
                "grid gap-3",
                snapshot.segments.length === 2 ? "grid-cols-2" : "grid-cols-3",
              )}
            >
              {snapshot.segments.map((segment) => (
                <span
                  key={segment.unit}
                  data-countdown-segment={segment.unit}
                  className={cx(
                    "flex flex-col items-center justify-center gap-1 rounded-md px-3 py-3.5 text-center",
                    snapshot.tone === "warning"
                      ? "border border-warning-strong/30 bg-warning-subtle text-warning"
                      : "bg-surface-sunken text-text",
                  )}
                >
                  <span className="font-mono text-2xl font-semibold leading-tight tabular-nums sm:text-3xl">
                    {segment.value}
                  </span>
                  <span
                    className={cx(
                      "text-sm font-medium",
                      snapshot.tone === "warning" ? "text-warning" : "text-muted",
                    )}
                  >
                    {segment.unit}
                  </span>
                </span>
              ))}
            </time>

            {progressPercent !== null && (
              <span
                aria-hidden="true"
                className={cx(
                  "ui-bar-track block h-1.5 w-full overflow-hidden rounded-full",
                  snapshot.tone === "warning" ? "bg-warning-subtle" : "bg-surface-sunken",
                )}
              >
                <span
                  className={cx(
                    "ui-bar-fill block h-full rounded-full transition-[width] duration-(--duration-base) motion-reduce:transition-none",
                    snapshot.tone === "warning" ? "bg-warning-strong" : "bg-muted",
                  )}
                  style={{ width: `${progressPercent}%` }}
                />
              </span>
            )}
          </>
        )}

        {snapshot.tone === "critical" && (
          <div className="inline-flex items-center gap-4">
            <time
              dateTime={deadlineIso}
              aria-hidden="true"
              data-countdown-ring=""
              className="relative inline-flex size-24 shrink-0 items-center justify-center"
            >
              <svg viewBox="0 0 88 88" className="size-full -rotate-90">
                <circle
                  cx="44"
                  cy="44"
                  r={RING_RADIUS}
                  fill="var(--color-danger-subtle)"
                  stroke="var(--color-surface-sunken)"
                  strokeWidth="7"
                />
                <circle
                  data-countdown-ring-progress=""
                  cx="44"
                  cy="44"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="var(--color-danger)"
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={ringDashOffset}
                  className="transition-[stroke-dashoffset] duration-700 ease-linear motion-reduce:duration-0 motion-reduce:transition-none"
                />
              </svg>
              <span className="absolute font-mono text-2xl font-semibold tabular-nums text-danger">
                {snapshot.remainingSeconds}
              </span>
            </time>
            {!showAction && (
              <span aria-hidden="true" className="text-sm font-medium text-danger">
                giây
              </span>
            )}
          </div>
        )}

        {snapshot.tone === "expired" && (
          <time dateTime={deadlineIso} aria-hidden="true" className="text-sm text-muted">
            {showExpiredDescription ? expiredDescription : snapshot.visualText}
          </time>
        )}
      </div>

      {showAction && (
        <div
          className={cx(
            "flex flex-col items-start gap-2",
            isCriticalSideBySide ? "pt-7" : "pt-0.5",
          )}
        >
          {isCriticalSideBySide && (
            <span aria-hidden="true" className="text-sm font-medium text-danger">
              giây
            </span>
          )}
          <div className="flex flex-wrap items-center gap-2">{action}</div>
        </div>
      )}

      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {snapshot.milestoneAnnouncement}
      </span>
    </div>
  );
}
