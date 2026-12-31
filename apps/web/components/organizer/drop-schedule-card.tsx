"use client";
// Lịch Phiên ghép đội trong trang quản trị cuộc thi (API-84). Phiên luôn mở lúc 20:00 giờ Việt Nam nên chỉ
// chọn ngày. Cuộc thi đã phát hành vẫn dời được phiên chưa có người đăng ký, kèm lý do.
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import {
  dropScheduleBody,
  sessionsByDay,
  upcomingDropDates,
  type SessionDay,
} from "@/lib/organizer/workspace-model";
import type { OrganizerCompetitionDetail } from "@/lib/organizer/workspace-api";

const REASON_MAX_LENGTH = 500;
/** Hai hàng ô trên màn rộng; nhiều hơn thì thu gọn để không đẩy phần quản trị xuống dưới. */
const VISIBLE_DAYS = 8;

export interface DropScheduleBody {
  readonly dropSchedule: readonly { startsAt: string }[];
  readonly reason?: string;
}

export function DropScheduleCard({
  competition,
  nowMs,
  saving,
  onSave,
}: {
  readonly competition: Pick<OrganizerCompetitionDetail, "status" | "dropSchedule">;
  readonly nowMs: number;
  readonly saving: boolean;
  readonly onSave: (body: DropScheduleBody) => Promise<boolean>;
}) {
  const [dates, setDates] = useState<readonly string[] | null>(null);
  const [reason, setReason] = useState("");
  const isPublished = competition.status === "PUBLISHED";
  const sessions = competition.dropSchedule.filter(({ batch }) => batch === 0);
  const past = sessions.filter(({ startsAt }) => Date.parse(startsAt) <= nowMs);
  const upcoming = sessions.filter(({ startsAt }) => Date.parse(startsAt) > nowMs);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dates === null) return;
    const body = dropScheduleBody(dates);
    if (await onSave(isPublished ? { ...body, reason: reason.trim() } : body)) {
      setDates(null);
      setReason("");
    }
  }

  return (
    <Card
      title="Lịch Phiên ghép đội"
      headingLevel={2}
      description="Mỗi phiên mở lúc 20:00, trước hạn nộp bài của vòng 1. Chỉ đổi được phiên chưa có người đăng ký."
    >
      {dates === null ? (
        <div className="flex flex-col items-start gap-4">
          {sessions.length === 0 ? (
            <p className="text-muted">Chưa có phiên nào.</p>
          ) : (
            <div className="flex w-full flex-col gap-2">
              {upcoming.length > 0 && <SessionDays sessions={upcoming} />}
              {past.length > 0 && (
                <details className="rounded-md border border-border">
                  <summary className="flex min-h-touch cursor-pointer items-center px-3 font-medium text-text">
                    Phiên đã qua ({past.length})
                  </summary>
                  <div className="border-t border-border p-3">
                    <SessionDays sessions={past} />
                  </div>
                </details>
              )}
            </div>
          )}
          <Button
            variant="secondary"
            onClick={() => {
              const nextDates = upcomingDropDates(competition.dropSchedule, nowMs);
              setDates(nextDates.length === 0 ? [""] : nextDates);
            }}
          >
            Đổi lịch
          </Button>
        </div>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
          {dates.map((date, index) => (
            <div key={index} className="flex flex-wrap items-end gap-2">
              <TextField
                label={`Ngày phiên ${index + 1}`}
                type="date"
                required
                value={date}
                onChange={(event) =>
                  setDates(dates.map((item, i) => (i === index ? event.target.value : item)))
                }
              />
              <Button
                variant="secondary"
                aria-label={`Bỏ phiên ${index + 1}`}
                onClick={() => setDates(dates.filter((_, i) => i !== index))}
              >
                Bỏ
              </Button>
            </div>
          ))}
          <Button
            variant="secondary"
            className="self-start"
            onClick={() => setDates([...dates, ""])}
          >
            Thêm phiên
          </Button>
          {isPublished && (
            <TextField
              label="Lý do đổi lịch"
              required
              maxLength={REASON_MAX_LENGTH}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              hint="Lý do được lưu vào nhật ký."
            />
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={saving}>
              Lưu lịch
            </Button>
            <Button variant="secondary" onClick={() => setDates(null)}>
              Hủy
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

type DropSession = OrganizerCompetitionDetail["dropSchedule"][number];

/** Lịch gom theo ngày, mỗi ngày một ô; quá nhiều ngày thì phần còn lại nằm trong khối mở rộng. */
function SessionDays({ sessions }: { readonly sessions: readonly DropSession[] }) {
  const days = sessionsByDay(sessions);
  const hiddenCount = days.length - VISIBLE_DAYS;
  return (
    <div className="flex flex-col gap-2">
      <DayGrid days={days.slice(0, VISIBLE_DAYS)} />
      {hiddenCount > 0 && (
        <details>
          <summary className="flex min-h-touch cursor-pointer items-center text-sm font-semibold text-primary">
            Xem thêm {hiddenCount} ngày
          </summary>
          <DayGrid days={days.slice(VISIBLE_DAYS)} />
        </details>
      )}
    </div>
  );
}

function DayGrid({ days }: { readonly days: readonly SessionDay[] }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-2">
      {days.map((day) => (
        <li key={day.date} className="rounded-md bg-surface-sunken px-3 py-2 text-sm tabular-nums">
          <span className="block font-medium text-text">{day.date}</span>
          <span className="text-muted">{day.times.join(", ")}</span>
        </li>
      ))}
    </ul>
  );
}
