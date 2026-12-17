"use client";

import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";

import {
  DEADLINE_WARNING_SECONDS,
  computeRemainingSeconds,
  computeServerOffsetMs,
  describeCountdown,
  parseTimeMs,
} from "@/components/ui/countdown";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icons";
import { StatusBadge } from "@/components/ui/status-badge";

import {
  COMPETITION_TEMPLATE_LABELS,
  describeCompetitionStatus,
  formatDateTimeGmt7,
  formatInterSchoolText,
  type CompetitionCardItem,
} from "./portal-model";

export interface CompetitionCardProps {
  readonly competition: CompetitionCardItem;
  readonly serverTime: string;
}

const COUNTDOWN_TICK_MS = 60_000;

export function CompetitionCard({ competition, serverTime }: CompetitionCardProps) {
  const statusInfo = describeCompetitionStatus(competition.status);
  const nextDropText = formatDateTimeGmt7(competition.nextDropSessionAt);
  const deadlineText = formatDateTimeGmt7(competition.registrationDeadline);
  const href = `/competitions/${competition.slug}` as Route;

  const deadlineMs = parseTimeMs(competition.registrationDeadline);
  const serverTimeMs = parseTimeMs(serverTime);
  const resetKey = `${deadlineMs}:${serverTimeMs}`;
  const initialRemaining = Math.max(0, Math.ceil((deadlineMs - serverTimeMs) / 1000));

  const [tickState, setTickState] = useState<{ readonly key: string; readonly remaining: number }>({
    key: resetKey,
    remaining: initialRemaining,
  });
  const remainingSeconds = tickState.key === resetKey ? tickState.remaining : initialRemaining;

  useEffect(() => {
    const mountedAtClientMs = Date.now();
    const serverOffsetMs = computeServerOffsetMs(serverTimeMs, mountedAtClientMs);
    const startRemaining = computeRemainingSeconds({
      deadlineMs,
      serverOffsetMs,
      clientNowMs: mountedAtClientMs,
    });

    if (startRemaining <= 0) return undefined;

    const timerId = window.setInterval(() => {
      const next = computeRemainingSeconds({
        deadlineMs,
        serverOffsetMs,
        clientNowMs: Date.now(),
      });
      setTickState({ key: resetKey, remaining: next });
      if (next <= 0) {
        window.clearInterval(timerId);
      }
    }, COUNTDOWN_TICK_MS);

    return () => {
      window.clearInterval(timerId);
    };
  }, [deadlineMs, resetKey, serverTimeMs]);

  const snapshot = describeCountdown(remainingSeconds, {
    mode: "deadline",
    warningThresholdSeconds: DEADLINE_WARNING_SECONDS,
    label: "Hạn đăng ký",
  });
  const deadlineIso = new Date(deadlineMs).toISOString();
  const isUrgent = snapshot.tone === "warning" || snapshot.tone === "critical";

  return (
    <article className="relative flex h-full min-w-0 flex-col justify-between gap-3 rounded-md border border-border bg-surface p-4 shadow-sm hover:shadow-md">
      {/* Hàng 1: mã trường + đơn vị tổ chức (truncate) | badge trạng thái cố định */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-sm text-muted">
          <span className="shrink-0 rounded-sm bg-surface-sunken px-1.5 py-0.5 font-mono text-xs font-semibold text-text">
            {competition.organizerUnit.university.code}
          </span>
          <span className="truncate font-medium">{competition.organizerUnit.name}</span>
        </div>
        <StatusBadge
          status={statusInfo.badgeStatus}
          label={statusInfo.label}
          className="shrink-0 whitespace-nowrap"
        />
      </div>

      {/* Hàng 2: tên cuộc thi nổi bật + dòng metadata gọn */}
      <div className="flex flex-col gap-1.5">
        <h3 className="text-base font-semibold leading-snug sm:text-lg">
          <Link
            href={href}
            className="text-text no-underline after:absolute after:inset-0 after:rounded-md hover:text-primary"
          >
            {competition.title}
          </Link>
        </h3>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted sm:text-sm">
          {competition.field !== null && competition.field.trim() !== "" && (
            <span className="rounded-full bg-surface-sunken px-2 py-0.5 font-medium text-muted">
              {competition.field}
            </span>
          )}
          <span className="rounded-full bg-surface-sunken px-2 py-0.5 font-medium text-muted">
            {COMPETITION_TEMPLATE_LABELS[competition.template]}
          </span>
          <span className="text-text">
            {formatInterSchoolText(competition.interSchoolRequirement)}
          </span>
        </div>
      </div>

      {/* Hàng 3: dải đếm ngược ngang tinh gọn */}
      <div
        data-tone={snapshot.tone}
        data-milestone={snapshot.milestoneKey}
        className={cx(
          "rounded-md border px-3 py-2 text-sm",
          snapshot.tone === "critical"
            ? "border-danger/40 bg-danger-subtle text-danger"
            : snapshot.tone === "warning"
              ? "border-warning-strong/40 bg-warning-subtle text-warning"
              : "border-border bg-surface-sunken text-text",
        )}
      >
        <div role="timer" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="sr-only">{snapshot.spokenText}</span>

          <span className="inline-flex items-center gap-1.5">
            <Icon
              name={snapshot.tone === "expired" ? "lock" : isUrgent ? "alert" : "clock"}
              className={
                snapshot.tone === "critical"
                  ? "text-danger"
                  : snapshot.tone === "warning"
                    ? "text-warning-strong"
                    : "text-muted"
              }
            />
            <time dateTime={deadlineIso} aria-hidden="true" className="font-semibold tabular-nums">
              {snapshot.visualText}
            </time>
          </span>

          {isUrgent ? (
            <span
              aria-hidden="true"
              className={cx(
                "inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-semibold",
                snapshot.tone === "critical"
                  ? "bg-surface/80 text-danger"
                  : "border border-warning-strong/30 bg-surface/80 text-warning",
              )}
            >
              <Icon
                name="clock"
                className={
                  snapshot.tone === "critical"
                    ? "size-3.5 text-danger"
                    : "size-3.5 text-warning-strong"
                }
              />
              <span>{snapshot.statusLabel}</span>
            </span>
          ) : (
            deadlineText !== null && (
              <span aria-hidden="true" className="text-xs text-muted sm:text-sm">
                Hạn: {deadlineText}
              </span>
            )
          )}
        </div>

        <span className="sr-only" aria-live="polite" aria-atomic="true">
          {snapshot.milestoneAnnouncement}
        </span>
      </div>

      {/* Hàng 4 (chân thẻ): Phiên ghép đội kế tiếp | Xem chi tiết */}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-border pt-3 text-xs text-muted sm:text-sm">
        <span className="flex min-w-0 items-center gap-1.5">
          <Icon name="clock" className="shrink-0 text-muted" />
          <span>
            Phiên ghép đội kế tiếp:{" "}
            <strong className="font-medium text-text">{nextDropText ?? "Chưa có lịch"}</strong>
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-primary">
          <span>Xem chi tiết</span>
          <Icon name="arrow-right" />
        </span>
      </div>
    </article>
  );
}
