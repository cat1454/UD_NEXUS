"use client";

import { useEffect, useState } from "react";

import {
  SESSION_WARNING_SECONDS,
  computeRemainingSeconds,
  computeServerOffsetMs,
  parseTimeMs,
  type TimeInput,
} from "@/components/ui/countdown";

import { DEADLINE_PROGRESS_WINDOW_SEC } from "./portal-model";

const CRITICAL_THRESHOLD_MS = SESSION_WARNING_SECONDS * 1000;
const PROGRESS_START_MS = DEADLINE_PROGRESS_WINDOW_SEC * 1000;
const WARNING_TRANSITION_MS = (DEADLINE_PROGRESS_WINDOW_SEC - 1) * 1000;

/**
 * Tính khoảng trễ tới lần cập nhật tiếp theo để tránh render thừa:
 * - Còn <= 60 giây: cập nhật mỗi 1 giây cho tới khi chạm 0.
 * - Ngoài 60 giây: cập nhật theo phút, nhưng luôn dừng đúng mốc 72 giờ (`259_200s`),
 *   mốc bắt đầu cảnh báo (`259_199s`) và mốc 60 giây (`60s`).
 */
export function computeNextCountdownDelayMs(remainingMs: number): number | null {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return null;
  }

  const currentSecond = Math.ceil(remainingMs / 1000);
  if (remainingMs <= CRITICAL_THRESHOLD_MS) {
    const nextSecondThresholdMs = (currentSecond - 1) * 1000;
    return Math.max(1, remainingMs - nextSecondThresholdMs);
  }

  const secondsIntoMinute = currentSecond % 60;
  const nextMinuteSeconds =
    secondsIntoMinute === 0 ? currentSecond - 60 : currentSecond - secondsIntoMinute;
  let nextThresholdMs = nextMinuteSeconds * 1000;

  if (remainingMs > PROGRESS_START_MS && PROGRESS_START_MS > nextThresholdMs) {
    nextThresholdMs = PROGRESS_START_MS;
  }

  if (remainingMs > WARNING_TRANSITION_MS && WARNING_TRANSITION_MS > nextThresholdMs) {
    nextThresholdMs = WARNING_TRANSITION_MS;
  }

  if (remainingMs > CRITICAL_THRESHOLD_MS && CRITICAL_THRESHOLD_MS > nextThresholdMs) {
    nextThresholdMs = CRITICAL_THRESHOLD_MS;
  }

  return Math.max(1, remainingMs - nextThresholdMs);
}

export interface LiveCountdownParams {
  readonly deadlineMs: number;
  readonly serverTimeMs: number;
  readonly serverOffsetMs?: number;
  readonly onTick: (remainingSeconds: number) => void;
}

/**
 * Lập lịch đếm ngược đồng bộ theo giờ máy chủ và trả về hàm dọn dẹp timer.
 */
export function startLiveCountdown({
  deadlineMs,
  serverTimeMs,
  serverOffsetMs,
  onTick,
}: LiveCountdownParams): () => void {
  const startedAtClientMs = Date.now();
  const resolvedServerOffsetMs =
    serverOffsetMs ?? computeServerOffsetMs(serverTimeMs, startedAtClientMs);
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let cancelled = false;

  const scheduleNext = () => {
    if (cancelled) return;
    const clientNowMs = Date.now();
    const remainingMs = deadlineMs - (clientNowMs + resolvedServerOffsetMs);
    const nextRemaining = computeRemainingSeconds({
      deadlineMs,
      serverOffsetMs: resolvedServerOffsetMs,
      clientNowMs,
    });
    onTick(nextRemaining);

    const delayMs = computeNextCountdownDelayMs(remainingMs);
    if (delayMs !== null) {
      timeoutId = globalThis.setTimeout(scheduleNext, delayMs);
    }
  };

  const initialRemainingMs = deadlineMs - (startedAtClientMs + resolvedServerOffsetMs);
  const firstDelayMs = computeNextCountdownDelayMs(initialRemainingMs);
  if (firstDelayMs !== null) {
    timeoutId = globalThis.setTimeout(scheduleNext, firstDelayMs);
  }

  return () => {
    cancelled = true;
    if (timeoutId !== undefined) {
      globalThis.clearTimeout(timeoutId);
    }
  };
}

/**
 * Hook đếm ngược dùng chung cho cả chế độ Thẻ và chế độ Bảng, đồng bộ theo `serverTime`
 * và `serverOffsetMs` cố định từ lúc nhận dữ liệu để không bị tua ngược khi chuyển chế độ xem.
 */
export function useLiveRemainingSeconds(
  deadline: TimeInput,
  serverTime: TimeInput,
  serverOffsetMs?: number,
): number {
  const deadlineMs = parseTimeMs(deadline);
  const serverTimeMs = parseTimeMs(serverTime);
  const resetKey = `${deadlineMs}:${serverTimeMs}:${serverOffsetMs ?? "mount"}`;
  const initialRemaining = Math.max(0, Math.ceil((deadlineMs - serverTimeMs) / 1000));

  const [tickState, setTickState] = useState<{ readonly key: string; readonly remaining: number }>(
    () => ({
      key: resetKey,
      remaining:
        serverOffsetMs !== undefined
          ? computeRemainingSeconds({ deadlineMs, serverOffsetMs, clientNowMs: Date.now() })
          : initialRemaining,
    }),
  );
  const remainingSeconds = tickState.key === resetKey ? tickState.remaining : initialRemaining;

  useEffect(() => {
    return startLiveCountdown({
      deadlineMs,
      serverTimeMs,
      serverOffsetMs,
      onTick: (nextRemaining) => {
        setTickState((prev) =>
          prev.key === resetKey && prev.remaining === nextRemaining
            ? prev
            : { key: resetKey, remaining: nextRemaining },
        );
      },
    });
  }, [deadlineMs, resetKey, serverOffsetMs, serverTimeMs]);

  return remainingSeconds;
}
