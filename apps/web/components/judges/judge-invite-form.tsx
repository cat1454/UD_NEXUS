"use client";
// Biểu mẫu mời giám khảo (API-96): hỗ trợ nhập một hoặc nhiều email (nội bộ Đại học Đà Nẵng hoặc Google cá nhân).
import { useId, useMemo, useRef, useState, type FormEvent } from "react";

import { Button, ErrorAlert, Icon, StatusBadge } from "@/components/ui";
import {
  inviteJudges,
  isClientApiError,
  type CreatedJudgeInvitation,
} from "@/lib/judging/api-client";
import {
  MAX_JUDGE_INVITE_EMAILS,
  describeJudgingMutationError,
  formatJudgingDateTime,
  getShortId,
  parseAndValidateJudgeEmails,
} from "@/lib/judging/view-models";

export interface JudgeInviteFormProps {
  readonly competitionId: string;
  readonly onSuccess: (invitations: readonly CreatedJudgeInvitation[]) => void;
  readonly onClose?: () => void;
}

export function JudgeInviteForm({ competitionId, onSuccess, onClose }: JudgeInviteFormProps) {
  const textareaId = useId();
  const hintId = useId();
  const errorId = useId();
  const [rawEmails, setRawEmails] = useState("");
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<{
    readonly title: string;
    readonly message: string;
    readonly hint: string;
    readonly correlationId: string | null;
  } | null>(null);
  const [lastResult, setLastResult] = useState<readonly CreatedJudgeInvitation[] | null>(null);
  const inFlightRef = useRef(false);

  const parsed = useMemo(() => parseAndValidateJudgeEmails(rawEmails), [rawEmails]);
  const showFieldError = touched && parsed.error !== null;
  const submitDisabledReason =
    parsed.emails.length === 0 && rawEmails.trim() === ""
      ? "Nhập ít nhất 1 địa chỉ email để gửi lời mời."
      : parsed.error !== null
        ? parsed.error
        : undefined;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    setSubmitError(null);
    if (inFlightRef.current || submitting || parsed.error !== null) return;

    inFlightRef.current = true;
    setSubmitting(true);
    try {
      const response = await inviteJudges(competitionId, parsed.emails);
      setLastResult(response.invitations);
      setRawEmails("");
      setTouched(false);
      onSuccess(response.invitations);
    } catch (error: unknown) {
      if (isClientApiError(error)) {
        const mapped = describeJudgingMutationError(error, "invite");
        setSubmitError({ ...mapped, correlationId: error.correlationId });
      } else {
        setSubmitError({
          title: "Chưa gửi được lời mời",
          message: "Không thể kết nối tới máy chủ để gửi lời mời.",
          hint: "Kiểm tra kết nối mạng rồi thử lại.",
          correlationId: null,
        });
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold text-text">Mời giám khảo tham gia hội đồng</h2>
          <p className="text-sm text-muted">
            Hỗ trợ cả giảng viên trong Đại học Đà Nẵng và chuyên gia ngoài trường sử dụng email
            Google cá nhân. Lời mời có hiệu lực 7 ngày kể từ khi gửi.
          </p>
        </div>
        {onClose !== undefined && (
          <Button
            variant="secondary"
            size="sm"
            disabledReason={submitting ? "Đang gửi lời mời" : undefined}
            onClick={onClose}
          >
            Thu gọn
          </Button>
        )}
      </div>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor={textareaId} className="font-medium text-text">
            Danh sách email giám khảo
            <span aria-hidden="true" className="text-danger">
              {" *"}
            </span>
          </label>
          <p id={hintId} className="text-sm text-muted">
            Nhập một hoặc nhiều email, ngăn cách bằng dấu phẩy, dấu chấm phẩy, khoảng trắng hoặc
            xuống dòng (tối đa {MAX_JUDGE_INVITE_EMAILS} email mỗi lần). Hệ thống tự động chuẩn hóa
            chữ thường và loại bỏ email trùng.
          </p>
          <textarea
            id={textareaId}
            rows={4}
            required
            value={rawEmails}
            disabled={submitting}
            onChange={(event) => {
              setRawEmails(event.target.value);
              if (submitError !== null) setSubmitError(null);
            }}
            onBlur={() => setTouched(true)}
            aria-invalid={showFieldError || undefined}
            aria-describedby={showFieldError ? `${hintId} ${errorId}` : hintId}
            placeholder={"vd: giamkhao1@dut.udn.vn\nchuyengia.ngoai@gmail.com"}
            className="min-h-28 w-full rounded-md border border-border-control bg-surface p-3 text-base text-text placeholder:text-muted focus:border-primary disabled:cursor-not-allowed disabled:bg-surface-sunken aria-[invalid=true]:border-2 aria-[invalid=true]:border-danger"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            {showFieldError ? (
              <p id={errorId} aria-live="polite" className="flex items-start gap-1 text-danger">
                <Icon name="alert" className="mt-0.5" />
                <span>{parsed.error}</span>
              </p>
            ) : (
              <p className="text-muted">
                {parsed.emails.length > 0
                  ? `Sẵn sàng gửi ${parsed.emails.length} email hợp lệ${parsed.duplicateCount > 0 ? ` (đã loại ${parsed.duplicateCount} email trùng)` : ""}.`
                  : "Chưa có email nào được nhập."}
              </p>
            )}
            <p className="text-muted tabular-nums">
              {parsed.emails.length}/{MAX_JUDGE_INVITE_EMAILS} email
            </p>
          </div>
        </div>

        {submitError !== null && (
          <ErrorAlert
            title={submitError.title}
            message={submitError.message}
            hint={submitError.hint}
            correlationId={submitError.correlationId}
          />
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            disabledReason={submitting ? undefined : submitDisabledReason}
          >
            {submitting ? "Đang gửi lời mời…" : "Gửi lời mời giám khảo"}
          </Button>
        </div>
      </form>

      {lastResult !== null && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col gap-2 rounded-md border border-success bg-success-subtle p-4 text-sm text-text"
        >
          <p className="flex items-center gap-2 font-semibold text-success">
            <Icon name="check" />
            <span>Đã tạo {lastResult.length} lời mời giám khảo</span>
          </p>
          <p className="text-muted">
            Trạng thái gửi thư đang được xử lý nền qua hệ thống. Lưu ý: danh sách Hội đồng chấm bên
            dưới không hiển thị lại địa chỉ email để bảo vệ thông tin cá nhân trước khi người nhận
            chấp nhận lời mời.
          </p>
          <ul className="flex flex-col gap-1.5 pt-1">
            {lastResult.map((item) => (
              <li
                key={item.invitationId}
                className="flex flex-wrap items-center gap-2 rounded-sm bg-surface px-3 py-2"
              >
                <span className="font-mono text-sm text-text">
                  Lời mời #{getShortId(item.invitationId)}
                </span>
                <StatusBadge status="PENDING" label="Chờ nhận lời" />
                <StatusBadge status="OPEN" label="Đang chờ gửi thư" />
                <span className="text-muted">Hết hạn: {formatJudgingDateTime(item.expiresAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
