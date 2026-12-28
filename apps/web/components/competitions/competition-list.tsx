"use client";

import type { Route } from "next";
import Link from "next/link";
import { useMemo } from "react";

import { describeCountdown } from "@/components/ui/countdown";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Icon } from "@/components/ui/icons";
import { StatusBadge } from "@/components/ui/status-badge";
import { schoolVisual } from "@/lib/schools";

import { CompetitionAgenda } from "./competition-agenda";
import { CompetitionCard } from "./competition-card";
import {
  DEADLINE_PROGRESS_WINDOW_SEC,
  describeCompetitionStatus,
  formatArchiveCounts,
  formatAwards,
  formatDateTimeGmt7,
  formatInterSchoolText,
  type CompetitionCardItem,
  type PortalViewMode,
} from "./portal-model";
import { useLiveRemainingSeconds } from "./use-live-countdown";

/** Cột riêng của cuộc thi đã tổ chức: hạn đăng ký và phiên ghép đội không còn ý nghĩa. */
const pastColumns: readonly DataTableColumn<CompetitionCardItem>[] = [
  {
    key: "archive",
    header: "Tham gia",
    cell: (row) => (row.archive ? formatArchiveCounts(row.archive) : "—"),
  },
  {
    key: "awards",
    header: "Giải đã công bố",
    cell: (row) => (row.archive ? formatAwards(row.archive.awards) : "—"),
  },
];

export function CompetitionDeadlineCell({
  deadline,
  serverTime,
  serverOffsetMs,
}: {
  readonly deadline: string;
  readonly serverTime: string;
  readonly serverOffsetMs?: number;
}) {
  const remainingSec = useLiveRemainingSeconds(deadline, serverTime, serverOffsetMs);
  const countdown = describeCountdown(remainingSec, {
    mode: "deadline",
    warningThresholdSeconds: DEADLINE_PROGRESS_WINDOW_SEC,
    label: "Hạn đăng ký",
  });
  const isUrgent = countdown.tone === "warning" || countdown.tone === "critical";
  const textToneClass =
    countdown.tone === "critical"
      ? "inline-flex items-center gap-1 font-medium text-danger"
      : countdown.tone === "warning"
        ? "inline-flex items-center gap-1 font-medium text-warning"
        : countdown.tone === "expired"
          ? "inline-flex items-center gap-1 text-muted"
          : "inline-flex items-center gap-1 text-text";
  const iconToneClass =
    countdown.tone === "critical"
      ? "text-danger"
      : countdown.tone === "warning"
        ? "text-warning-strong"
        : "text-muted";

  return (
    <div
      data-tone={countdown.tone}
      data-milestone={countdown.milestoneKey}
      className="flex flex-col gap-1"
    >
      <span className={textToneClass}>
        <Icon
          name={countdown.tone === "expired" ? "lock" : isUrgent ? "alert" : "clock"}
          className={iconToneClass}
        />
        <span className="tabular-nums">{countdown.visualText}</span>
      </span>
      <span className="text-sm text-muted">{formatDateTimeGmt7(deadline) ?? "—"}</span>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {countdown.milestoneAnnouncement}
      </span>
    </div>
  );
}

export interface CompetitionListProps {
  readonly items: readonly CompetitionCardItem[];
  readonly view: PortalViewMode;
  readonly isPast: boolean;
  /** Người đã đăng nhập xem danh sách theo hạn; khách xem thẻ. */
  readonly isAgenda?: boolean;
  readonly caption: string;
  readonly serverTime: string;
  readonly serverOffsetMs: number;
}

export function CompetitionList({
  items,
  view,
  isPast,
  isAgenda = false,
  caption,
  serverTime,
  serverOffsetMs,
}: CompetitionListProps) {
  const tableColumns = useMemo<readonly DataTableColumn<CompetitionCardItem>[]>(() => {
    const liveColumns: readonly DataTableColumn<CompetitionCardItem>[] = [
      {
        key: "deadline",
        header: "Hạn đăng ký",
        cell: (row) => (
          <CompetitionDeadlineCell
            deadline={row.registrationDeadline}
            serverTime={serverTime}
            serverOffsetMs={serverOffsetMs}
          />
        ),
      },
      {
        key: "nextDrop",
        header: "Phiên ghép đội kế tiếp",
        cell: (row) => formatDateTimeGmt7(row.nextDropSessionAt) ?? "Chưa có lịch",
      },
    ];
    return [
      {
        key: "title",
        header: "Cuộc thi",
        cell: (row) => (
          <div className="flex flex-col gap-1">
            <Link
              href={`/competitions/${row.slug}` as Route}
              className="font-semibold text-primary underline-offset-4 hover:text-primary-hover hover:underline"
            >
              {row.title}
            </Link>
            {row.field !== null && row.field.trim() !== "" && (
              <span className="text-sm text-muted">{row.field}</span>
            )}
          </div>
        ),
      },
      {
        key: "organizer",
        header: "Đơn vị tổ chức",
        cell: (row) => {
          const school = schoolVisual(row.organizerUnit.university.code);
          return (
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: school.color }}
              />
              <span className="font-mono text-xs font-semibold text-text">
                {row.organizerUnit.university.code}
              </span>
              <span aria-hidden="true" className="text-border">
                ·
              </span>
              <span>{row.organizerUnit.name}</span>
            </span>
          );
        },
      },
      {
        key: "status",
        header: "Trạng thái",
        cell: (row) => {
          const info = describeCompetitionStatus(row.status);
          return <StatusBadge status={info.badgeStatus} label={info.label} />;
        },
      },
      {
        key: "interSchool",
        header: "Liên trường & quy mô",
        cell: (row) => formatInterSchoolText(row.interSchoolRequirement),
      },
      ...(isPast ? pastColumns : liveColumns),
    ];
  }, [isPast, serverOffsetMs, serverTime]);

  if (view === "table") {
    return (
      <DataTable
        caption={caption}
        hideCaption
        columns={tableColumns}
        rows={items}
        rowKey={(row) => row.id}
      />
    );
  }
  if (isAgenda) {
    return (
      <CompetitionAgenda items={items} serverTime={serverTime} serverOffsetMs={serverOffsetMs} />
    );
  }
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
      {items.map((item) => (
        <CompetitionCard
          key={item.id}
          competition={item}
          serverTime={serverTime}
          serverOffsetMs={serverOffsetMs}
        />
      ))}
    </div>
  );
}
