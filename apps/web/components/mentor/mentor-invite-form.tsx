"use client";
// Mời Cố vấn bằng email (SC-27, API-95).
import { useId, useState, type FormEvent } from "react";

import { ActionError, Button, useFocusInvalid } from "@/components/ui";
import { MAX_JUDGE_INVITE_EMAILS, parseAndValidateJudgeEmails } from "@/lib/judging/view-models";
import { inviteMentors } from "@/lib/mentoring/organizer-client";
import { applicationProblem, type ApplicationProblem } from "@/lib/teams/application-model";

export interface MentorInviteFormProps {
  readonly competitionId: string;
  readonly onInvited: (message: string) => void;
}

export function MentorInviteForm({ competitionId, onInvited }: MentorInviteFormProps) {
  const id = useId();
  const [rawEmails, setRawEmails] = useState("");
  const [showError, setShowError] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<ApplicationProblem | null>(null);
  const parsed = parseAndValidateJudgeEmails(rawEmails);
  const { formRef, focusInvalid } = useFocusInvalid();
  const fieldError = showError ? parsed.error : null;

  async function send(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    setShowError(true);
    setProblem(null);
    if (parsed.error !== null) {
      focusInvalid();
      return;
    }
    setSending(true);
    try {
      const { invitations } = await inviteMentors(competitionId, parsed.emails);
      setRawEmails("");
      setShowError(false);
      onInvited(`Đã tạo ${invitations.length} lời mời. Thư mời đang được gửi, có hiệu lực 7 ngày.`);
    } catch (error) {
      setProblem(applicationProblem(error, "Chưa gửi được lời mời."));
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={(event) => void send(event)}
      className="flex flex-col gap-2"
      noValidate
    >
      <label htmlFor={`${id}-emails`} className="font-medium text-text">
        Mời Cố vấn bằng email
      </label>
      <p id={`${id}-hint`} className="text-sm text-muted">
        Nhận email trường và email Google cá nhân. Nhiều email thì cách nhau bằng dấu phẩy hoặc
        xuống dòng, tối đa {MAX_JUDGE_INVITE_EMAILS} email mỗi lần.
      </p>
      <textarea
        spellCheck={false}
        id={`${id}-emails`}
        rows={2}
        required
        value={rawEmails}
        disabled={sending}
        placeholder="covan@dut.udn.vn"
        aria-invalid={fieldError !== null || undefined}
        aria-describedby={fieldError === null ? `${id}-hint` : `${id}-hint ${id}-error`}
        onChange={(event) => setRawEmails(event.target.value)}
        className="w-full rounded-md border border-border-control bg-surface p-3 text-text placeholder:text-muted focus:border-primary aria-[invalid=true]:border-2 aria-[invalid=true]:border-danger"
      />
      {fieldError !== null && (
        <p id={`${id}-error`} role="alert" className="text-sm text-danger">
          {fieldError}
        </p>
      )}
      <ActionError error={problem} />
      <Button type="submit" className="w-fit" loading={sending}>
        Gửi lời mời
      </Button>
    </form>
  );
}
