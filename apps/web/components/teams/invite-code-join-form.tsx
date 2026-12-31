"use client";
// Biểu mẫu gia nhập đội bằng mã mời 6 ký tự dạng XXX-XXX (U06, API-24, T-052).
// Dùng 1 ô nhập duy nhất (design-system.md §6), chấp nhận chữ thường/dấu cách/gạch ngang,
// khóa ô nhập và nút khi nhận 429 RATE_LIMITED kèm đếm ngược thời gian chờ.
import Link from "next/link";
import { APPEAL_PATH } from "@/lib/appeal";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { cx } from "@/components/ui/cx";
import { Button, ErrorAlert, TextField } from "@/components/ui";
import { isVerificationRejectedError } from "@/lib/teams/identity-state";
import {
  ClientApiError,
  isClientApiError,
  joinTeamByCode,
  type JoinTeamResponse,
} from "@/lib/teams/api-client";
import {
  formatRetryAfterDuration,
  inspectInviteCodeInput,
  validateInviteCodeBeforeSubmit,
} from "@/lib/teams/view-models";

export interface InviteCodeJoinFormProps {
  /** Giá trị ban đầu của ô mã mời (ví dụ khi mở từ liên kết hay test trạng thái). */
  readonly initialCode?: string;
  /** Số giây khóa ban đầu do quá số lần thử (hỗ trợ kiểm thử và khôi phục trạng thái). */
  readonly initialRateLimitSeconds?: number;
  /** Gọi khi người dùng chưa khai báo định danh sinh viên (QT1) để mở hộp thoại SC-08. */
  readonly onIdentityRequired?: (pendingCode: string) => void;
  /** Gọi khi gia nhập đội thành công để điều hướng sang /teams/[teamId]. */
  readonly onJoined: (result: JoinTeamResponse) => void;
  /** Nút gửi sử dụng kiểu nút chính xanh (mặc định) hay CTA đen khi là hành động duy nhất. */
  readonly submitVariant?: "primary" | "cta";
  readonly className?: string;
}

export function InviteCodeJoinForm({
  initialCode = "",
  initialRateLimitSeconds = 0,
  onIdentityRequired,
  onJoined,
  submitVariant = "primary",
  className,
}: InviteCodeJoinFormProps) {
  const [rawCode, setRawCode] = useState(initialCode);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<ClientApiError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [rateLimitSeconds, setRateLimitSeconds] = useState(initialRateLimitSeconds);
  const inFlightRef = useRef(false);
  const inputId = useId();

  useEffect(() => {
    if (rateLimitSeconds <= 0) return undefined;
    const timer = window.setInterval(() => {
      setRateLimitSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [rateLimitSeconds]);

  const preview = inspectInviteCodeInput(rawCode);
  const isRateLimited = rateLimitSeconds > 0;

  async function submitJoin(codeToSubmit: string) {
    if (inFlightRef.current || submitting || isRateLimited) return;
    setFieldError(null);
    setApiError(null);

    const validationMessage = validateInviteCodeBeforeSubmit(codeToSubmit);
    if (validationMessage !== null) {
      setFieldError(validationMessage);
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);
    try {
      const joined = await joinTeamByCode(codeToSubmit);
      onJoined(joined);
    } catch (error) {
      if (isClientApiError(error)) {
        if (
          error.errorCode === "STUDENT_IDENTITY_REQUIRED" &&
          !isVerificationRejectedError(error) &&
          onIdentityRequired !== undefined
        ) {
          onIdentityRequired(codeToSubmit);
          return;
        }
        if (error.errorCode === "RATE_LIMITED") {
          setRateLimitSeconds(error.retryAfterSeconds ?? 60);
        }
        if (error.errorCode === "INVITE_CODE_INVALID") {
          // Lỗi mã chỉ hiện một lần, ngay dưới ô nhập, không lặp thêm hộp cảnh báo.
          setFieldError(
            error.message.trim() === "" ? "Kiểm tra lại mã mời vừa nhập." : error.message,
          );
          return;
        }
        setApiError(error);
      } else {
        setApiError(
          new ClientApiError({
            statusCode: 0,
            errorCode: "NETWORK_ERROR",
            message: "Không thể gửi yêu cầu vào đội.",
            hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
          }),
        );
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitJoin(rawCode);
  }

  // Nút luôn bấm được (trừ khi bị tạm khóa): mã trống hoặc sai định dạng được báo sau khi bấm,
  // không hiện lỗi ngay khi trang vừa mở.
  const disabledReason = isRateLimited
    ? `Tạm khóa nhập mã, thử lại sau ${formatRetryAfterDuration(rateLimitSeconds)}.`
    : undefined;

  return (
    <form onSubmit={handleSubmit} noValidate className={className}>
      {/* Đủ chỗ thì ô và nút nằm một hàng; có lỗi dưới ô thì nút xuống hàng để vẫn thẳng đáy. */}
      <div
        className={cx(
          "flex flex-wrap gap-3",
          (fieldError ?? preview.formatWarning) === null && !isRateLimited
            ? "items-end"
            : "flex-col",
        )}
      >
        <TextField
          id={inputId}
          className="min-w-0 flex-[1_1_14rem]"
          label="Mã mời 6 ký tự"
          required
          inputMode="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="K7X-P3M"
          hint={
            preview.formatted !== null ? (
              <span>
                Tự chuẩn hóa thành{" "}
                <strong className="font-mono font-semibold text-text">{preview.formatted}</strong>.
              </span>
            ) : (
              "Gõ chữ thường, dấu cách hay gạch ngang đều được."
            )
          }
          error={fieldError ?? preview.formatWarning}
          value={rawCode}
          disabled={isRateLimited || submitting}
          inputClassName="font-mono tracking-[0.12em]"
          onChange={(event) => {
            setRawCode(event.target.value.slice(0, 32));
            setFieldError(null);
            if (apiError?.errorCode !== "RATE_LIMITED") {
              setApiError(null);
            }
          }}
        />
        <div className="flex flex-wrap items-center gap-3 pb-1">
          <Button
            type="submit"
            variant={submitVariant}
            loading={submitting}
            disabledReason={disabledReason}
          >
            Vào đội
          </Button>
        </div>
      </div>

      {isRateLimited && (
        <div className="mt-4">
          <ErrorAlert
            title="Bạn đã nhập sai mã quá nhiều lần"
            message={`Ô nhập tạm khóa để bảo vệ mã mời. Thử lại sau ${formatRetryAfterDuration(rateLimitSeconds)}.`}
            hint="Nếu không chắc mã mời, hãy xin Trưởng nhóm gửi đường dẫn mời trực tiếp."
            correlationId={apiError?.correlationId}
          />
        </div>
      )}

      {!isRateLimited && apiError !== null && (
        <div className="mt-4 flex flex-col gap-2">
          <ErrorAlert
            message={apiError.message}
            hint={apiError.hint}
            correlationId={apiError.correlationId}
            onRetry={
              apiError.errorCode === "NETWORK_ERROR" || apiError.errorCode === "SERVICE_NOT_READY"
                ? () => void submitJoin(rawCode)
                : undefined
            }
            retrying={submitting}
          />
          {apiError.errorCode === "UNAUTHENTICATED" && (
            <Link
              href={{ pathname: "/login", query: { returnTo: "/teams/join" } }}
              className="inline-flex min-h-touch w-fit items-center font-medium text-primary underline underline-offset-4"
            >
              Đăng nhập lại để tiếp tục
            </Link>
          )}
          {apiError.errorCode === "ACCOUNT_SUSPENDED" && (
            <Link
              href={{ pathname: APPEAL_PATH }}
              prefetch={false}
              className="inline-flex min-h-touch w-fit items-center font-medium text-primary underline underline-offset-4"
            >
              Xem quyết định và gửi khiếu nại
            </Link>
          )}
        </div>
      )}
    </form>
  );
}
