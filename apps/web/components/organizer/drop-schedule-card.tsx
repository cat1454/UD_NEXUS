"use client";
// Lịch Phiên ghép đội trong trang quản trị cuộc thi (API-84). Phiên luôn mở lúc 20:00 giờ Việt Nam nên chỉ
// chọn ngày. Cuộc thi đã phát hành vẫn dời được phiên chưa có người đăng ký, kèm lý do.
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import {
  dropScheduleBody,
  formatOrganizerDate,
  upcomingDropDates,
} from "@/lib/organizer/workspace-model";
import type { OrganizerCompetitionDetail } from "@/lib/organizer/workspace-api";

const REASON_MAX_LENGTH = 500;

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
            <ul className="flex flex-col gap-1">
              {sessions.map((session) => (
                <li key={session.id}>
                  {formatOrganizerDate(session.startsAt)}
                  {Date.parse(session.startsAt) <= nowMs && (
                    <span className="text-muted"> · Đã qua</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Button
            variant="secondary"
            onClick={() => {
              const upcoming = upcomingDropDates(competition.dropSchedule, nowMs);
              setDates(upcoming.length === 0 ? [""] : upcoming);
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
