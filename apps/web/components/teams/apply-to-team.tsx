"use client";
// Gửi đơn vào đội từ thẻ đội đang tuyển (U06, T-426).
import { TEAM_APPLICATION_MESSAGE_MAX_LENGTH } from "@ud-nexus/core/team";
import Link from "next/link";
import { useId, useState, type FormEvent } from "react";

import { Button, Dialog, ErrorAlert, StatusBadge } from "@/components/ui";
import { submitTeamApplication, type TeamApplication } from "@/lib/teams/application-client";
import { applicationProblem, type ApplicationProblem } from "@/lib/teams/application-model";
import type { RecruitingTeam } from "@/lib/teams/recruitment-client";

export type ApplyState = "OPEN" | "PENDING" | "REJECTED" | "HAS_TEAM";

const BLOCKED_LABELS = {
  PENDING: "Đã gửi đơn",
  REJECTED: "Đội chưa nhận đơn của bạn",
} as const;

export function ApplyToTeam({
  team,
  state,
  onSubmitted,
}: {
  readonly team: RecruitingTeam;
  readonly state: ApplyState;
  readonly onSubmitted: (application: TeamApplication) => void;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<ApplicationProblem | null>(null);
  const messageId = useId();

  if (state === "HAS_TEAM") {
    return <p className="text-sm text-muted">Bạn đã có đội trong cuộc thi này.</p>;
  }
  if (state !== "OPEN") {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge status={state} label={BLOCKED_LABELS[state]} />
        <Link
          href={{ pathname: "/teams", hash: "don-vao-doi" }}
          className="inline-flex min-h-touch items-center text-sm text-primary underline underline-offset-4 md:min-h-target"
        >
          Xem đơn của tôi
        </Link>
      </div>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setProblem(null);
    try {
      const application = await submitTeamApplication(team.recruitmentId, message);
      setOpen(false);
      onSubmitted(application);
    } catch (error) {
      setProblem(applicationProblem(error, "Chưa gửi được đơn."));
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <Button
        size="sm"
        className="w-full sm:w-fit"
        aria-label={`Gửi đơn vào ${team.teamName}`}
        onClick={() => {
          setProblem(null);
          setOpen(true);
        }}
      >
        Gửi đơn
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Gửi đơn vào ${team.teamName}`}
        description="Trưởng nhóm sẽ thấy họ tên, trường và lời giới thiệu của bạn. Email và MSSV không hiện."
        closeDisabled={sending}
      >
        <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <label htmlFor={messageId} className="font-medium text-text">
              Lời giới thiệu (không bắt buộc)
            </label>
            <p id={`${messageId}-hint`} className="text-sm text-muted">
              Bạn làm được gì và vì sao chọn đội này. Không ghi số điện thoại, email hoặc đường dẫn.
              Tối đa {TEAM_APPLICATION_MESSAGE_MAX_LENGTH} ký tự.
            </p>
            <textarea
              id={messageId}
              data-dialog-initial-focus=""
              aria-describedby={`${messageId}-hint`}
              rows={5}
              maxLength={TEAM_APPLICATION_MESSAGE_MAX_LENGTH}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              className="w-full resize-y rounded-md border border-border-control bg-surface px-3 py-2 text-base leading-relaxed text-text focus:border-primary"
            />
          </div>
          {problem !== null && <ErrorAlert message={problem.message} hint={problem.hint} />}
          <Button type="submit" loading={sending} className="w-full sm:w-fit sm:self-end">
            Gửi đơn
          </Button>
        </form>
      </Dialog>
    </>
  );
}
