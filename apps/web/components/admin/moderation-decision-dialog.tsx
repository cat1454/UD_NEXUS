"use client";
// Hộp thoại quyết định của trang Kiểm duyệt, dùng cho kết luận báo cáo và xử lý khiếu nại. Không chọn
// sẵn phương án nào (design-system.md §11); lỗi API hiện ngay trong hộp thoại và giữ nội dung đã nhập.
import { useId, useState, type ReactNode } from "react";

import { Button, Dialog, ErrorAlert } from "@/components/ui";
import type { ApiCallResult, ApiProblem } from "@/lib/portal/api-client";

import {
  MODERATION_NOTE_MAX_LENGTH,
  decisionBlocker,
  type DecisionOption,
} from "./admin-moderation-model";
import { ReasonField } from "./reason-field";

export interface ModerationDecisionDialogProps<T extends string, R> {
  readonly title: string;
  readonly description: string;
  readonly legend: string;
  readonly options: readonly DecisionOption<T>[];
  readonly noteLabel: string;
  readonly notePlaceholder: string;
  readonly submit: (value: T, note: string) => Promise<ApiCallResult<R>>;
  readonly onDone: (result: R) => void;
  readonly onClose: () => void;
  /** Dữ liệu đã đổi ở nơi khác (409, 404): đóng hộp thoại và tải lại danh sách. */
  readonly onStale: () => void;
  readonly children?: ReactNode;
}

const CONFLICT_STATUSES: readonly number[] = [404, 409];

/** Chỉ mount khi mở, nên mỗi lần mở là một biểu mẫu trống. */
export function ModerationDecisionDialog<T extends string, R>({
  title,
  description,
  legend,
  options,
  noteLabel,
  notePlaceholder,
  submit,
  onDone,
  onClose,
  onStale,
  children,
}: ModerationDecisionDialogProps<T, R>) {
  const [choice, setChoice] = useState<T | null>(null);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<{ status: number; problem: ApiProblem } | null>(null);
  const baseId = useId();
  const selected = options.find((option) => option.value === choice);
  const noteRequired = selected?.noteRequired ?? true;

  async function handleSubmit() {
    if (selected === undefined || submitting) return;
    setSubmitting(true);
    setFailure(null);
    const result = await submit(selected.value, note);
    setSubmitting(false);
    if (result.ok) onDone(result.data);
    else setFailure({ status: result.status, problem: result.problem });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      closeDisabled={submitting}
      title={title}
      description={description}
      footer={
        <>
          <Button
            variant="secondary"
            disabledReason={submitting ? "Đang xử lý" : undefined}
            onClick={onClose}
          >
            Hủy
          </Button>
          <Button
            variant={selected?.variant ?? "primary"}
            loading={submitting}
            disabledReason={decisionBlocker(selected, note)}
            onClick={() => void handleSubmit()}
          >
            {selected?.confirmLabel ?? "Ghi quyết định"}
          </Button>
        </>
      }
    >
      {children}
      <fieldset className="flex flex-col gap-2" disabled={submitting}>
        <legend className="mb-2 font-medium text-text">
          {legend}
          <span aria-hidden="true" className="text-danger">
            {" *"}
          </span>
        </legend>
        {options.map((option) => {
          const effectId = `${baseId}-${option.value}-effect`;
          return (
            <div
              key={option.value}
              className="rounded-md border border-border-control bg-surface p-3 has-checked:border-primary has-checked:bg-primary-subtle"
            >
              <label className="flex min-h-touch cursor-pointer items-center gap-3 font-medium text-text">
                <input
                  type="radio"
                  name={`${baseId}-decision`}
                  value={option.value}
                  required
                  checked={choice === option.value}
                  onChange={() => setChoice(option.value)}
                  aria-describedby={effectId}
                  className="size-5 shrink-0 accent-primary"
                />
                {option.label}
              </label>
              <p id={effectId} className="pl-8 text-sm text-text">
                {option.effect}
              </p>
            </div>
          );
        })}
      </fieldset>
      <ReasonField
        id={`${baseId}-note`}
        label={noteRequired ? noteLabel : `${noteLabel} (không bắt buộc)`}
        value={note}
        onChange={setNote}
        placeholder={notePlaceholder}
        error={null}
        maxLength={MODERATION_NOTE_MAX_LENGTH}
        disabled={submitting}
        required={noteRequired}
      />
      {selected?.noteHint !== undefined && <p className="text-sm text-text">{selected.noteHint}</p>}
      {failure !== null && (
        <ErrorAlert
          title="Chưa ghi được quyết định"
          message={failure.problem.message}
          hint={failure.problem.hint}
          correlationId={failure.problem.correlationId}
          action={
            CONFLICT_STATUSES.includes(failure.status) ? (
              <Button variant="secondary" size="sm" onClick={onStale}>
                Tải lại danh sách
              </Button>
            ) : undefined
          }
        />
      )}
    </Dialog>
  );
}
