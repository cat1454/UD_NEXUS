"use client";
// Bật, tắt cố vấn và đặt hạn mức buổi của một vòng (SC-27, API-94).
import { useId, useState, type FormEvent } from "react";

import { ActionError, Button, StatusBadge } from "@/components/ui";
import type { OrganizerCompetitionRound } from "@/lib/judging/api-client";
import { describeRoundStatus } from "@/lib/judging/view-models";
import { configureRoundMentoring } from "@/lib/mentoring/organizer-client";
import { formatRoundLabel } from "@/lib/rounds/round-label";
import { applicationProblem, type ApplicationProblem } from "@/lib/teams/application-model";

const DEFAULT_SESSIONS = 2;
/** Trần nhập trên giao diện để chặn gõ nhầm; API nhận tới 32767. */
const MAX_SESSIONS = 50;

export interface RoundMentoringFormProps {
  readonly round: OrganizerCompetitionRound;
  readonly onSaved: (message: string) => void;
}

export function RoundMentoringForm({ round, onSaved }: RoundMentoringFormProps) {
  const id = useId();
  const [enabled, setEnabled] = useState(round.mentoringEnabled);
  const [sessions, setSessions] = useState(String(round.mentorSessionsPerTeam ?? DEFAULT_SESSIONS));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<ApplicationProblem | null>(null);

  const quota = Number(sessions);
  const isQuotaValid = Number.isInteger(quota) && quota >= 1 && quota <= MAX_SESSIONS;
  const isChanged =
    enabled !== round.mentoringEnabled || (enabled && quota !== round.mentorSessionsPerTeam);
  const isTurningOff = round.mentoringEnabled && !enabled;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || !isChanged || (enabled && !isQuotaValid)) return;
    setSaving(true);
    setProblem(null);
    try {
      await configureRoundMentoring(round.id, enabled ? quota : null);
      onSaved(
        enabled
          ? `${round.name}: mỗi đội được đặt tối đa ${quota} buổi cố vấn.`
          : `${round.name}: đã tắt cố vấn.`,
      );
    } catch (error) {
      setProblem(applicationProblem(error, "Chưa lưu được cấu hình cố vấn."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void save(event)}
      aria-label={`Cố vấn ở ${round.name}`}
      className="flex flex-col gap-3"
      noValidate
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-lg text-text">{formatRoundLabel(round.seq, round.name)}</h3>
        <StatusBadge status={round.status} label={describeRoundStatus(round.status)} />
      </div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <label className="flex min-h-touch items-center gap-2 text-text">
          <input
            type="checkbox"
            className="size-5 accent-primary"
            checked={enabled}
            disabled={saving}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          Cho đội đặt lịch cố vấn
        </label>
        {enabled && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-sessions`} className="text-sm font-medium text-text">
              Số buổi tối đa mỗi đội
            </label>
            <input
              id={`${id}-sessions`}
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_SESSIONS}
              value={sessions}
              disabled={saving}
              aria-invalid={!isQuotaValid || undefined}
              aria-describedby={isQuotaValid ? undefined : `${id}-error`}
              onChange={(event) => setSessions(event.target.value)}
              className="min-h-touch w-32 rounded-md border border-border-control bg-surface px-3 text-text focus:border-primary aria-[invalid=true]:border-2 aria-[invalid=true]:border-danger"
            />
          </div>
        )}
        {isChanged && (
          <Button
            type="submit"
            loading={saving}
            disabledReason={enabled && !isQuotaValid ? "Sửa số buổi trước khi lưu" : undefined}
          >
            Lưu
          </Button>
        )}
      </div>
      {enabled && !isQuotaValid && (
        <p id={`${id}-error`} className="text-sm text-danger">
          Nhập số nguyên từ 1 đến {MAX_SESSIONS}.
        </p>
      )}
      {isTurningOff && (
        <p className="text-sm text-muted">
          Tắt cố vấn thì đội không đặt thêm được lịch ở vòng này. Lịch đã đặt vẫn giữ nguyên.
        </p>
      )}
      <ActionError error={problem} />
    </form>
  );
}
