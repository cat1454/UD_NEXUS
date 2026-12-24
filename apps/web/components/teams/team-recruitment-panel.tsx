"use client";
// Tin tuyển thành viên trong Không gian đội (SC-09, U05, T-425). Trưởng nhóm đăng, sửa, đóng; thành viên xem.
import { TEAM_RECRUITMENT_DESCRIPTION_MAX_LENGTH } from "@ud-nexus/core/team";
import Link from "next/link";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";

import { DROP_AXIS_LABELS } from "@/components/drop/registration-model";
import {
  Button,
  ConfirmDialog,
  ActionError,
  ErrorAlert,
  LoadingSkeleton,
  StatusBadge,
  TextField,
} from "@/components/ui";
import { isClientApiError, type TeamSpaceData } from "@/lib/teams/api-client";
import {
  closeTeamRecruitment,
  getTeamRecruitment,
  saveTeamRecruitment,
  type TeamRecruitment,
  type TeamRecruitmentInput,
} from "@/lib/teams/recruitment-client";
import {
  RECRUITMENT_CLOSED_LABELS,
  draftFromRecruitment,
  fromVietnamInputValue,
  newRecruitmentDraft,
  type RecruitmentDraft,
} from "@/lib/teams/recruitment-model";
import { formatVietnamDateTime } from "@/lib/teams/view-models";

const FIELD_CLASS =
  "min-h-touch w-full rounded-md border border-border-control bg-surface px-3 text-base text-text focus:border-primary";

interface Problem {
  readonly message: string;
  readonly hint?: string;
  readonly errorCode?: string;
}

function toProblem(error: unknown): Problem {
  if (!isClientApiError(error)) return { message: "Chưa lưu được. Kiểm tra mạng rồi thử lại." };
  const details = error.details as { fields?: readonly { message: string }[] } | undefined;
  const field = details?.fields?.[0]?.message;
  return field === undefined
    ? { message: error.message, hint: error.hint, errorCode: error.errorCode }
    : { message: field };
}

export function TeamRecruitmentPanel({ team }: { readonly team: TeamSpaceData }) {
  const { teamId } = team;
  const isLeader = team.myRole === "LEADER";
  const [current, setCurrent] = useState<TeamRecruitment | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<RecruitmentDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmingClose, setConfirmingClose] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getTeamRecruitment(teamId, controller.signal).then(
      (recruitment) => {
        if (controller.signal.aborted) return;
        setCurrent(recruitment);
        setStatus("ready");
      },
      () => {
        if (!controller.signal.aborted) setStatus("failed");
      },
    );
    return () => controller.abort();
  }, [teamId, attempt]);

  const isOpen = current?.status === "OPEN";

  async function run(action: () => Promise<TeamRecruitment>, doneMessage: string) {
    if (saving) return;
    setSaving(true);
    setProblem(null);
    setNotice(null);
    try {
      setCurrent(await action());
      setDraft(null);
      setConfirmingClose(false);
      setNotice(doneMessage);
    } catch (error) {
      setProblem(toProblem(error));
    } finally {
      setSaving(false);
    }
  }

  function submit(input: TeamRecruitmentInput) {
    void run(
      () => saveTeamRecruitment(teamId, input, isOpen ? "update" : "create"),
      isOpen ? "Đã lưu thay đổi." : "Đã đăng tin tuyển.",
    );
  }

  return (
    <section
      aria-labelledby="team-recruitment-heading"
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="team-recruitment-heading" className="text-lg text-text">
          Tuyển thành viên công khai
        </h2>
        {current !== null && (
          <StatusBadge status={current.status} label={isOpen ? "Đang nhận đơn" : "Đã đóng"} />
        )}
      </div>
      <p className="text-sm text-muted">
        Tin hiện tên đội và trường của các thành viên cho mọi người đã đăng nhập. Muốn tìm đồng đội
        ẩn danh, hãy dùng{" "}
        <Link href={{ pathname: "/drop" }} className="text-primary underline underline-offset-4">
          Phiên ghép đội
        </Link>
        .
      </p>

      {status === "loading" && (
        <LoadingSkeleton variant="lines" count={2} label="Đang tải tin tuyển" />
      )}
      {status === "failed" && (
        <ErrorAlert
          message="Không tải được tin tuyển của đội."
          onRetry={() => {
            setStatus("loading");
            setAttempt((value) => value + 1);
          }}
        />
      )}
      {notice !== null && (
        <p role="status" className="rounded-md bg-success-subtle px-3 py-2 text-sm text-success">
          {notice}
        </p>
      )}

      {status === "ready" && draft === null && (
        <>
          {current === null ? (
            <p className="text-sm text-text">Đội chưa đăng tin tuyển nào.</p>
          ) : (
            <RecruitmentSummary recruitment={current} />
          )}
          {isLeader && (
            <div className="flex flex-wrap items-start gap-3">
              <Button
                size="sm"
                variant={isOpen ? "secondary" : "primary"}
                disabledReason={
                  !isOpen && !team.eligibility.hasOpenSlot
                    ? "Đội đã đủ số thành viên tối đa."
                    : undefined
                }
                onClick={() => {
                  setNotice(null);
                  setProblem(null);
                  setDraft(
                    isOpen && current !== null
                      ? draftFromRecruitment(current)
                      : newRecruitmentDraft(
                          team.neededAxis,
                          team.competition.registrationDeadline,
                          Date.now(),
                        ),
                  );
                }}
              >
                {isOpen ? "Sửa tin" : "Đăng tin tuyển"}
              </Button>
              {isOpen && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setProblem(null);
                    setConfirmingClose(true);
                  }}
                >
                  Đóng tin…
                </Button>
              )}
            </div>
          )}
        </>
      )}

      {draft !== null && (
        <RecruitmentForm
          draft={draft}
          openSeats={team.competition.maxTeamSize - team.eligibility.memberCount}
          registrationDeadline={team.competition.registrationDeadline}
          submitLabel={isOpen ? "Lưu thay đổi" : "Đăng tin"}
          saving={saving}
          problem={problem}
          onChange={setDraft}
          onCancel={() => setDraft(null)}
          onSubmit={submit}
        />
      )}

      <ConfirmDialog
        open={confirmingClose}
        onClose={() => {
          if (!saving) setConfirmingClose(false);
        }}
        onConfirm={() => void run(() => closeTeamRecruitment(teamId), "Đã đóng tin tuyển.")}
        title="Đóng tin tuyển?"
        description="Tin sẽ rời danh sách đội đang tuyển. Bạn có thể đăng tin mới bất cứ lúc nào trước hạn đăng ký."
        confirmLabel="Đóng tin"
        loading={saving}
      >
        {problem !== null && <ErrorAlert message={problem.message} hint={problem.hint} />}
      </ConfirmDialog>
    </section>
  );
}

function RecruitmentSummary({ recruitment }: { readonly recruitment: TeamRecruitment }) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      {recruitment.closedReason !== null && (
        <p className="text-muted">{RECRUITMENT_CLOSED_LABELS[recruitment.closedReason]}</p>
      )}
      <p className="break-words whitespace-pre-line text-text">{recruitment.description}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
        <dt className="text-muted">Cần mảng</dt>
        <dd className="font-medium text-text">
          {DROP_AXIS_LABELS[recruitment.neededAxis] ?? recruitment.neededAxis}
        </dd>
        <dt className="text-muted">Số người cần</dt>
        <dd className="font-medium text-text tabular-nums">{recruitment.slots}</dd>
        <dt className="text-muted">Hạn nhận đơn</dt>
        <dd className="font-medium text-text tabular-nums">
          {formatVietnamDateTime(recruitment.applyDeadline)}
        </dd>
      </dl>
    </div>
  );
}

interface RecruitmentFormProps {
  readonly draft: RecruitmentDraft;
  readonly openSeats: number;
  readonly registrationDeadline: string;
  readonly submitLabel: string;
  readonly saving: boolean;
  readonly problem: Problem | null;
  readonly onChange: (draft: RecruitmentDraft) => void;
  readonly onCancel: () => void;
  readonly onSubmit: (input: TeamRecruitmentInput) => void;
}

function RecruitmentForm({
  draft,
  openSeats,
  registrationDeadline,
  submitLabel,
  saving,
  problem,
  onChange,
  onCancel,
  onSubmit,
}: RecruitmentFormProps) {
  const descriptionId = useId();
  const axisId = useId();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const applyDeadline = fromVietnamInputValue(draft.applyDeadline);
    if (applyDeadline === null) return;
    onSubmit({
      description: draft.description,
      neededAxis: draft.neededAxis as TeamRecruitmentInput["neededAxis"],
      slots: Number(draft.slots),
      applyDeadline,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4 border-t border-border pt-4">
      <div className="flex flex-col gap-1">
        <FormLabel htmlFor={descriptionId}>Giới thiệu đội và người đội cần</FormLabel>
        <p id={`${descriptionId}-hint`} className="text-sm text-muted">
          Không ghi số điện thoại, email hoặc đường dẫn. Tối đa{" "}
          {TEAM_RECRUITMENT_DESCRIPTION_MAX_LENGTH} ký tự.
        </p>
        <textarea
          id={descriptionId}
          aria-describedby={`${descriptionId}-hint`}
          rows={5}
          required
          maxLength={TEAM_RECRUITMENT_DESCRIPTION_MAX_LENGTH}
          value={draft.description}
          onChange={(event) => onChange({ ...draft, description: event.target.value })}
          className={`${FIELD_CLASS} resize-y py-2 leading-relaxed`}
        />
      </div>
      <div className="flex flex-col gap-1">
        <FormLabel htmlFor={axisId}>Mảng đội cần</FormLabel>
        <select
          id={axisId}
          required
          value={draft.neededAxis}
          onChange={(event) => onChange({ ...draft, neededAxis: event.target.value })}
          className={FIELD_CLASS}
        >
          {Object.entries(DROP_AXIS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <TextField
        label="Số người cần"
        hint={`Đội còn ${openSeats} chỗ.`}
        type="number"
        inputMode="numeric"
        min={1}
        max={openSeats}
        required
        value={draft.slots}
        onChange={(event) => onChange({ ...draft, slots: event.target.value })}
      />
      <TextField
        label="Hạn nhận đơn (giờ Việt Nam)"
        hint={`Không sau hạn đăng ký ${formatVietnamDateTime(registrationDeadline)}.`}
        type="datetime-local"
        required
        value={draft.applyDeadline}
        onChange={(event) => onChange({ ...draft, applyDeadline: event.target.value })}
      />
      <ActionError error={problem} />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="sm" loading={saving}>
          {submitLabel}
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>
          Hủy
        </Button>
      </div>
    </form>
  );
}

function FormLabel({
  htmlFor,
  children,
}: {
  readonly htmlFor: string;
  readonly children: ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className="font-medium text-text">
      {children}
      <span aria-hidden="true" className="text-danger">
        {" *"}
      </span>
    </label>
  );
}
