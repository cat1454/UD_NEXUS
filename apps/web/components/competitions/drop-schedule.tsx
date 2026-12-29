// Lịch Phiên ghép đội gom theo ngày: mỗi ngày một dòng giờ, chỉ ghi trạng thái khi khác "Đã lên lịch".
import { StatusBadge } from "@/components/ui";
import { DayHeading } from "@/components/ui/day-heading";
import { groupByVnDay, vnDateParts } from "@/components/ui/vn-date";

import {
  formatDropSessionStatusLabel,
  resolveDropSessionBadgeStatus,
  type CompetitionDetailData,
} from "./detail-view-models";

type Session = CompetitionDetailData["dropSessions"][number];

export function DropSchedule({
  sessions,
  nowMs,
}: {
  readonly sessions: readonly Session[];
  readonly nowMs: number;
}) {
  const ordered = [...sessions].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const days = groupByVnDay(ordered, (session) => session.startsAt) ?? [];
  return (
    <ul className="flex flex-col gap-4">
      {days.map((day) => (
        <li key={day.key} className="flex flex-col gap-2">
          <DayHeading iso={day.iso} nowMs={nowMs} />
          {groupByBatch(day.items).map(({ batch, items }) => (
            <div key={batch} className="flex flex-col gap-1.5">
              <p className="text-sm text-muted">
                {batch === 0 ? "Phiên chính thức" : `Phiên bổ sung đợt ${batch}`}
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {items.map((session) => (
                  <li
                    key={session.id}
                    className="flex min-h-8 items-center gap-2 rounded-md bg-surface-sunken px-2.5"
                  >
                    <time
                      dateTime={session.startsAt}
                      className="text-sm font-semibold text-text tabular-nums"
                    >
                      {vnDateParts(session.startsAt)?.time}
                    </time>
                    {session.status !== "SCHEDULED" && (
                      <StatusBadge
                        status={resolveDropSessionBadgeStatus(session.status)}
                        label={formatDropSessionStatusLabel(session.status)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </li>
      ))}
    </ul>
  );
}

function groupByBatch(sessions: readonly Session[]) {
  const batches = [...new Set(sessions.map((session) => session.batch))].sort((a, b) => a - b);
  return batches.map((batch) => ({
    batch,
    items: sessions.filter((session) => session.batch === batch),
  }));
}
