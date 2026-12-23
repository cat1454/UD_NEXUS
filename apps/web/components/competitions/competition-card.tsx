"use client";

import type { Route } from "next";
import Image from "next/image";
import Link from "next/link";

import { describeCountdown, parseTimeMs } from "@/components/ui/countdown";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icons";
import { StatusBadge } from "@/components/ui/status-badge";
import { schoolVisual } from "@/lib/schools";

import {
  COMPETITION_TEMPLATE_LABELS,
  DEADLINE_PROGRESS_WINDOW_SEC,
  computeDeadlineProgress,
  describeCompetitionStatus,
  formatArchiveCounts,
  formatDateTimeGmt7,
  formatInterSchoolText,
  type CompetitionArchive,
  type CompetitionCardItem,
} from "./portal-model";
import { useLiveRemainingSeconds } from "./use-live-countdown";

export interface CompetitionCardProps {
  readonly competition: CompetitionCardItem;
  readonly serverTime: string;
  readonly serverOffsetMs?: number;
}

export function CompetitionCard({ competition, serverTime, serverOffsetMs }: CompetitionCardProps) {
  const statusInfo = describeCompetitionStatus(competition.status);
  const nextDropText = formatDateTimeGmt7(competition.nextDropSessionAt);
  const deadlineText = formatDateTimeGmt7(competition.registrationDeadline);
  const href = `/competitions/${competition.slug}` as Route;

  const deadlineMs = parseTimeMs(competition.registrationDeadline);
  const remainingSeconds = useLiveRemainingSeconds(
    competition.registrationDeadline,
    serverTime,
    serverOffsetMs,
  );

  const snapshot = describeCountdown(remainingSeconds, {
    mode: "deadline",
    warningThresholdSeconds: DEADLINE_PROGRESS_WINDOW_SEC,
    label: "Hạn đăng ký",
  });
  const progress = computeDeadlineProgress(remainingSeconds);
  const deadlineIso = new Date(deadlineMs).toISOString();
  const isUrgent = snapshot.tone === "warning" || snapshot.tone === "critical";
  const school = schoolVisual(competition.organizerUnit.university.code);
  const metadataParts = [
    competition.field !== null && competition.field.trim() !== "" ? competition.field.trim() : null,
    COMPETITION_TEMPLATE_LABELS[competition.template],
  ].filter((part): part is string => part !== null);
  const countdownTextClass =
    snapshot.tone === "critical"
      ? "text-danger"
      : snapshot.tone === "warning"
        ? "text-warning"
        : snapshot.tone === "expired"
          ? "text-muted"
          : "text-text";

  return (
    <article className="group relative flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-surface transition-colors duration-(--duration-fast) hover:border-primary/45">
      {/* Vạch màu nhận diện trường thành viên ĐHĐN */}
      <div
        aria-hidden="true"
        className="h-[3px] w-full shrink-0"
        style={{ backgroundColor: school.color }}
      />

      <div className="flex flex-1 flex-col justify-between gap-4 p-5">
        {/* Hàng 1: logo + mã trường + đơn vị tổ chức | badge trạng thái */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-sm text-muted">
            {school.logoSrc !== null && (
              <Image
                src={school.logoSrc}
                alt=""
                width={20}
                height={20}
                className="size-5 shrink-0 object-contain"
              />
            )}
            <span className="shrink-0 font-mono text-xs font-semibold text-text">
              {competition.organizerUnit.university.code}
            </span>
            <span aria-hidden="true" className="text-border">
              ·
            </span>
            <span className="truncate">{competition.organizerUnit.name}</span>
          </div>
          <StatusBadge
            status={statusInfo.badgeStatus}
            label={statusInfo.label}
            className="shrink-0 whitespace-nowrap"
          />
        </div>

        {/* Hàng 2: tên cuộc thi + dòng metadata phẳng */}
        <div className="flex flex-col gap-1.5">
          <h3 className="text-base font-semibold leading-snug sm:text-lg">
            <Link
              href={href}
              className="inline-block min-h-target text-text no-underline transition-colors duration-(--duration-fast) after:absolute after:inset-0 after:rounded-xl group-hover:text-primary"
            >
              {competition.title}
            </Link>
          </h3>

          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted">
            {metadataParts.map((part) => (
              <span key={part} className="inline-flex items-center gap-2">
                <span>{part}</span>
                <span aria-hidden="true" className="text-border">
                  ·
                </span>
              </span>
            ))}
            <span className="text-text">
              {formatInterSchoolText(competition.interSchoolRequirement)}
            </span>
          </p>
        </div>

        {competition.archive ? (
          <ArchiveSummary
            archive={competition.archive}
            resultsHref={
              competition.status === "RESULTS_PUBLISHED" || competition.archive.awards.length > 0
                ? (`/competitions/${competition.slug}/results` as Route)
                : null
            }
          />
        ) : (
          <>
            {/* Hàng 3: đếm ngược phẳng (không hộp viền lồng) + thanh tiến độ mảnh 72 giờ cuối */}
            <div
              data-tone={snapshot.tone}
              data-milestone={snapshot.milestoneKey}
              className="flex flex-col gap-1.5 pt-1 text-sm"
            >
              <div
                role="timer"
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
              >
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
                  <time
                    dateTime={deadlineIso}
                    aria-hidden="true"
                    className={cx("font-semibold tabular-nums", countdownTextClass)}
                  >
                    {snapshot.visualText}
                  </time>
                </span>

                {isUrgent ? (
                  <span
                    aria-hidden="true"
                    className={cx(
                      "inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-semibold",
                      snapshot.tone === "critical"
                        ? "bg-danger-subtle text-danger"
                        : "bg-warning-subtle text-warning",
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

              {progress !== null && (
                <div
                  role="progressbar"
                  aria-label="Tiến độ thời gian 72 giờ cuối trước hạn đăng ký"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress.roundedPercent}
                  data-warning={progress.isWarning ? "true" : "false"}
                  className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken"
                >
                  <div
                    className={cx(
                      "h-full rounded-full transition-[width] duration-200",
                      snapshot.tone === "critical"
                        ? "bg-danger"
                        : progress.isWarning
                          ? "bg-warning-strong"
                          : "bg-primary",
                    )}
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
              )}

              <span className="sr-only" aria-live="polite" aria-atomic="true">
                {snapshot.milestoneAnnouncement}
              </span>
            </div>

            {/* Hàng 4 (chân thẻ): Phiên ghép đội kế tiếp | Xem chi tiết */}
            <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-border/70 pt-3 text-xs text-muted sm:text-sm">
              <span className="flex min-w-0 items-center gap-1.5">
                <Icon name="clock" className="shrink-0 text-muted" />
                <span>
                  Phiên ghép đội kế tiếp:{" "}
                  <strong className="font-medium text-text">
                    {nextDropText ?? "Chưa có lịch"}
                  </strong>
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-primary">
                <span>Xem chi tiết</span>
                <Icon
                  name="arrow-right"
                  className="transition-transform duration-(--duration-fast) group-hover:translate-x-0.5"
                />
              </span>
            </div>
          </>
        )}
      </div>
    </article>
  );
}

const MAX_CARD_AWARDS = 3;

/** Phần thân thẻ của cuộc thi đã tổ chức: số liệu tham gia, giải đã công bố và lối vào kết quả. */
function ArchiveSummary({
  archive,
  resultsHref,
}: {
  readonly archive: CompetitionArchive;
  /** `null` khi cuộc thi lưu trữ mà chưa từng công bố giải. */
  readonly resultsHref: Route | null;
}) {
  const awards = archive.awards.slice(0, MAX_CARD_AWARDS);
  const hiddenCount = archive.awards.length - awards.length;
  return (
    <>
      <div className="flex flex-col gap-2 text-sm">
        <p className="font-semibold tabular-nums text-text">{formatArchiveCounts(archive)}</p>
        {awards.length === 0 ? (
          <p className="text-muted">Chưa công bố giải</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {awards.map((award) => (
              <li key={`${award.awardTitle}-${award.teamName}`} className="break-words">
                <span className="text-muted">{award.awardTitle}:</span>{" "}
                <span className="font-medium text-text">{award.teamName}</span>
              </li>
            ))}
            {hiddenCount > 0 && <li className="text-muted">và {hiddenCount} giải khác</li>}
          </ul>
        )}
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 border-t border-border/70 pt-2 text-sm">
        <span className="text-muted">Xem chi tiết cuộc thi</span>
        {resultsHref !== null && (
          <Link
            href={resultsHref}
            prefetch={false}
            className="relative z-10 inline-flex min-h-target items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
          >
            Xem kết quả
            <Icon name="arrow-right" />
          </Link>
        )}
      </div>
    </>
  );
}
