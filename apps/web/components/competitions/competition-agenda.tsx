"use client";
// Danh sách cuộc thi sau đăng nhập (design-system.md §13): gom theo ngày hết hạn, mỗi hàng mở đầu
// bằng ô hình riêng của cuộc thi.
// Cùng dữ liệu và cùng đếm ngược với CompetitionCard của trang khách.
import type { Route } from "next";
import Link from "next/link";

import { describeCountdown } from "@/components/ui/countdown";
import { cx } from "@/components/ui/cx";
import { DayHeading } from "@/components/ui/day-heading";
import { Icon } from "@/components/ui/icons";
import { StatusBadge } from "@/components/ui/status-badge";
import { groupByVnDay, vnDateParts } from "@/components/ui/vn-date";

import { CompetitionLogo } from "./competition-logo";
import { OrganizerLogo } from "./organizer-logo";
import {
  DEADLINE_PROGRESS_WINDOW_SEC,
  describeCompetitionStatus,
  formatArchiveCounts,
  formatAwards,
  formatDateTimeGmt7,
  formatInterSchoolText,
  type CompetitionCardItem,
} from "./portal-model";
import { useLiveRemainingSeconds } from "./use-live-countdown";

type RowTone = "normal" | "warning" | "danger" | "muted";
type CountdownTone = ReturnType<typeof describeCountdown>["tone"];

const DATE_TONES: Partial<Record<CountdownTone, RowTone>> = {
  critical: "danger",
  warning: "warning",
  expired: "muted",
};

const TEXT_TONES: Record<RowTone, string> = {
  normal: "text-text",
  warning: "text-warning",
  danger: "text-danger",
  muted: "text-muted",
};

export interface CompetitionAgendaProps {
  readonly items: readonly CompetitionCardItem[];
  readonly serverTime: string;
  readonly serverOffsetMs?: number;
}

export function CompetitionAgenda({ items, ...clock }: CompetitionAgendaProps) {
  const groups = groupByVnDay(items, (item) => item.registrationDeadline);
  if (groups === null) {
    return (
      <ul className="flex flex-col gap-8">
        {items.map((item) => (
          <AgendaRow key={item.id} competition={item} hasFullDate {...clock} />
        ))}
      </ul>
    );
  }
  return (
    <ul className="flex flex-col gap-9">
      {groups.map((group) => (
        <li key={group.key} className="flex flex-col gap-4">
          <DayHeading iso={group.iso} nowMs={Date.parse(clock.serverTime)} />
          <ul className="flex flex-col gap-7">
            {group.items.map((item) => (
              <AgendaRow key={item.id} competition={item} {...clock} />
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function AgendaRow({
  competition,
  serverTime,
  serverOffsetMs,
  hasFullDate = false,
}: Omit<CompetitionAgendaProps, "items"> & {
  readonly competition: CompetitionCardItem;
  /** Danh sách không gom theo ngày: ghi cả ngày trong hàng. */
  readonly hasFullDate?: boolean;
}) {
  const remainingSeconds = useLiveRemainingSeconds(
    competition.registrationDeadline,
    serverTime,
    serverOffsetMs,
  );
  const countdown = describeCountdown(remainingSeconds, {
    mode: "deadline",
    warningThresholdSeconds: DEADLINE_PROGRESS_WINDOW_SEC,
    label: "Hạn đăng ký",
  });
  const tone = DATE_TONES[countdown.tone] ?? "normal";
  const status = describeCompetitionStatus(competition.status);
  const { archive } = competition;
  const field = competition.field?.trim() ?? "";
  const nextDrop = formatDateTimeGmt7(competition.nextDropSessionAt);

  return (
    <li
      data-tone={countdown.tone}
      className="group relative grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 md:grid-cols-[auto_minmax(0,1fr)_12.5rem] md:gap-x-6"
    >
      <CompetitionLogo
        id={competition.id}
        title={competition.title}
        slug={competition.slug}
        bannerUrl={competition.bannerUrl}
        appearance={competition.appearance}
        size="lg"
        className="row-span-2 md:row-span-1"
      />

      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="flex min-w-0 items-center gap-2 text-sm text-muted">
          <OrganizerLogo
            logoUrl={competition.organizerUnit.logoUrl}
            universityCode={competition.organizerUnit.university.code}
          />
          <span className="min-w-0 truncate">
            {competition.organizerUnit.name} ({competition.organizerUnit.university.code})
          </span>
        </p>
        <h3 className="text-lg leading-snug font-semibold md:text-2xl">
          <Link
            href={`/competitions/${competition.slug}` as Route}
            className="inline-block min-h-target text-text no-underline transition-colors duration-(--duration-fast) after:absolute after:inset-0 group-hover:text-primary"
          >
            {competition.title}
          </Link>
        </h3>
        <p className="flex items-center gap-1.5 text-sm font-medium text-text md:text-base">
          <Icon name="clock" className="shrink-0 text-muted" />
          Hạn đăng ký{" "}
          {hasFullDate
            ? formatDateTimeGmt7(competition.registrationDeadline)
            : (vnDateParts(competition.registrationDeadline)?.time ?? "")}
        </p>
        <p className="text-sm text-muted">
          {formatInterSchoolText(competition.interSchoolRequirement)}
          {field !== "" && <> · {field}</>}
        </p>
      </div>

      <div className="col-start-2 mt-3 flex min-w-0 flex-col items-start gap-1.5 text-sm md:col-start-3 md:mt-0">
        <StatusBadge status={status.badgeStatus} label={status.label} />
        {archive ? (
          <>
            <p className="font-semibold tabular-nums">{formatArchiveCounts(archive)}</p>
            <p className="break-words text-muted">
              {archive.awards.length === 0 ? "Chưa công bố giải" : formatAwards(archive.awards)}
            </p>
            {(competition.status === "RESULTS_PUBLISHED" || archive.awards.length > 0) && (
              <Link
                href={`/competitions/${competition.slug}/results` as Route}
                prefetch={false}
                className="relative z-10 inline-flex min-h-target items-center font-medium text-primary underline-offset-4 hover:underline pointer-coarse:min-h-touch"
              >
                Xem kết quả
              </Link>
            )}
          </>
        ) : (
          <>
            <p
              role="timer"
              className={cx("text-base font-semibold tabular-nums", TEXT_TONES[tone])}
            >
              <span className="sr-only">{countdown.spokenText}</span>
              <span aria-hidden="true" className="inline-flex items-center gap-1.5">
                <Icon
                  name={tone === "muted" ? "lock" : tone === "normal" ? "clock" : "alert"}
                  className="shrink-0"
                />
                {countdown.visualText}
              </span>
            </p>
            <p className="text-muted">
              {nextDrop === null ? "Chưa có lịch ghép đội" : `Ghép đội ${nextDrop}`}
            </p>
            <span className="sr-only" aria-live="polite" aria-atomic="true">
              {countdown.milestoneAnnouncement}
            </span>
          </>
        )}
      </div>
    </li>
  );
}
