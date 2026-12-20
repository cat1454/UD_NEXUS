"use client";
// Đồng hồ gọn có nhãn chữ cho trang đăng ký: "Còn 1:12 để xác nhận", "Còn 2 ngày 05:12 tới giờ mở
// phiên". Bù lệch giờ máy chủ bằng helper chung của @/components/ui; trình đọc màn hình đọc một câu đầy
// đủ qua tên của role="timer" và chỉ nghe báo ở các mốc (mỗi phút, 30 giây, 10 giây).
import { useEffect, useRef, useState } from "react";

import {
  computeRemainingSeconds,
  computeServerOffsetMs,
  describeCountdown,
  parseTimeMs,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";

import { formatMmSs } from "./clock";
import { phaseTone, type PhaseTone } from "./phase-timer";

const TONE: Record<PhaseTone, string> = {
  normal: "border-border bg-surface-sunken text-text",
  warning: "border-warning-strong bg-warning-subtle text-warning",
  danger: "border-danger bg-danger-subtle text-danger",
  expired: "border-border bg-surface-sunken text-muted",
};

export interface SessionCountdownProps {
  readonly deadlineIso: string;
  readonly serverNowMs: number;
  /** Đuôi câu: "để xác nhận", "tới giờ mở phiên". */
  readonly suffix: string;
  /** Nhãn đầy đủ cho trình đọc màn hình, ví dụ "Hạn xác nhận tham gia". */
  readonly spokenLabel: string;
  readonly onExpire?: () => void;
}

function visualRemaining(seconds: number): string {
  if (seconds >= 86_400) {
    const days = Math.floor(seconds / 86_400);
    const hours = Math.floor((seconds % 86_400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${days} ngày ${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  }
  if (seconds >= 3600) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${hours} giờ ${String(minutes).padStart(2, "0")} phút`;
  }
  return formatMmSs(seconds);
}

export function SessionCountdown({
  deadlineIso,
  serverNowMs,
  suffix,
  spokenLabel,
  onExpire,
}: SessionCountdownProps) {
  const deadlineMs = parseTimeMs(deadlineIso);
  const resetKey = `${deadlineMs}:${serverNowMs}`;
  const initial = Math.max(0, Math.ceil((deadlineMs - serverNowMs) / 1000));
  const [tick, setTick] = useState({ key: resetKey, remaining: initial });
  const remaining = tick.key === resetKey ? tick.remaining : initial;
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    const mountedAt = Date.now();
    const offset = computeServerOffsetMs(serverNowMs, mountedAt);
    if (
      computeRemainingSeconds({ deadlineMs, serverOffsetMs: offset, clientNowMs: mountedAt }) <= 0
    )
      return undefined;
    const timer = window.setInterval(() => {
      const next = computeRemainingSeconds({
        deadlineMs,
        serverOffsetMs: offset,
        clientNowMs: Date.now(),
      });
      setTick({ key: resetKey, remaining: next });
      if (next <= 0) {
        window.clearInterval(timer);
        onExpireRef.current?.();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deadlineMs, resetKey, serverNowMs]);

  const snapshot = describeCountdown(remaining, { mode: "session", label: spokenLabel });
  const tone = phaseTone(remaining);

  return (
    <>
      <span
        role="timer"
        tabIndex={0}
        aria-label={snapshot.spokenText}
        data-tone={tone}
        className={cx(
          "inline-flex min-h-touch w-fit items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold tabular-nums transition-colors duration-(--duration-base)",
          TONE[tone],
          tone === "danger" && "ui-attention",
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
          {remaining <= 0 ? "Đã hết giờ" : `Còn ${visualRemaining(remaining)} ${suffix}`}
        </span>
      </span>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {snapshot.milestoneAnnouncement}
      </span>
    </>
  );
}
