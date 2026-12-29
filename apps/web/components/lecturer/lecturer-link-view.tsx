"use client";
// Liên kết email cán bộ (SC-51, ADR-57): đăng nhập Google cá nhân, nhập email trường và mã OTP, rồi vào
// thẳng khu Giảng viên. Email không phân biệt được giảng viên thì gửi yêu cầu cho Quản trị viên.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { LECTURER_HOME_PATH } from "@/components/login/login-logic";
import { Button, ErrorAlert, Icon, TextField } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import type { LecturerLinkState } from "@/lib/lecturer/link-state";
import { requestPortalJson, type ApiProblem } from "@/lib/portal/api-client";
import {
  isClientApiError,
  requestSchoolEmailOtp,
  verifySchoolEmailOtp,
} from "@/lib/teams/api-client";
import { formatRetryAfterDuration, formatVietnamDateTime } from "@/lib/teams/view-models";

const REQUESTS_API_PATH = "/api/v1/me/staff-role-requests";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_PATTERN = /^\d{6}$/;

const NETWORK_PROBLEM: ApiProblem = {
  message: "Không kết nối được tới máy chủ.",
  hint: "Kiểm tra kết nối mạng rồi thử lại.",
};

function toProblem(error: unknown): ApiProblem {
  if (!isClientApiError(error)) return NETWORK_PROBLEM;
  return {
    message: error.message,
    hint: error.hint,
    correlationId: error.correlationId ?? undefined,
  };
}

function sendStaffRoleRequest() {
  return requestPortalJson<unknown>(REQUESTS_API_PATH, { method: "POST" });
}

function Notice({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-md border border-info/30 bg-info-subtle p-4">
      <Icon name="info" className="mt-0.5 shrink-0 text-info" />
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-base font-semibold text-text">{title}</h2>
        <div className="text-text">{children}</div>
      </div>
    </div>
  );
}

const LINK_STEPS = [
  { label: "Đăng nhập Google", status: "done" },
  { label: "Chấp thuận dữ liệu", status: "done" },
  { label: "Xác minh email cán bộ", status: "current" },
] as const;

export function LecturerLinkView({ state }: { readonly state: LecturerLinkState }) {
  return (
    <section className="mx-auto flex w-full max-w-xl min-w-0 flex-col gap-6">
      <header className="flex flex-col gap-1 border-b border-border pb-4">
        <h1 className="text-2xl font-semibold text-text">Liên kết email cán bộ</h1>
        <p className="text-muted">
          Xác minh một lần để mở khu Giảng viên. Những lần sau bạn chỉ cần đăng nhập bằng tài khoản
          Google đang dùng.
        </p>
      </header>
      <ol aria-label="Tiến trình liên kết" className="flex items-center gap-2">
        {LINK_STEPS.map((step, index) => (
          <li
            key={step.label}
            aria-current={step.status === "current" ? "step" : undefined}
            className={`flex min-w-0 items-center gap-2 ${index < LINK_STEPS.length - 1 ? "flex-1" : "shrink-0"}`}
          >
            <span
              aria-hidden="true"
              className={
                step.status === "done"
                  ? "inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-success-subtle text-success"
                  : "inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-white"
              }
            >
              {step.status === "done" ? <Icon name="check" className="size-3.5" /> : index + 1}
            </span>
            <span
              className={
                step.status === "current"
                  ? "truncate text-xs font-semibold text-text sm:text-sm"
                  : "truncate text-xs text-muted max-sm:sr-only sm:text-sm"
              }
            >
              {step.label}
            </span>
            {index < LINK_STEPS.length - 1 && (
              <span aria-hidden="true" className="h-px flex-1 bg-border" />
            )}
          </li>
        ))}
      </ol>
      {state.kind === "verify" && <VerifyForm />}
      {state.kind === "request" && <RequestCard state={state} />}
      {state.kind === "pending" && (
        <Notice title="Yêu cầu đang chờ duyệt">
          <p>
            Quản trị viên Đại học Đà Nẵng đang xem yêu cầu gửi lúc{" "}
            {formatVietnamDateTime(state.createdAt)} với email{" "}
            <strong className="font-semibold break-all">{state.schoolEmail}</strong>. Bạn sẽ nhận
            thông báo khi có kết quả.
          </p>
        </Notice>
      )}
      {state.kind === "student-work" && (
        <Notice title="Tài khoản này còn đội thi hoặc đề tài">
          <p>
            Rời đội và đóng đề tài trước khi chuyển sang giảng viên, hoặc đăng xuất rồi dùng một tài
            khoản Google khác.
          </p>
        </Notice>
      )}
      {state.kind === "student-account" && (
        <Notice title="Tài khoản này đã xác minh là sinh viên">
          <p>
            Nếu bạn là giảng viên, hãy đăng xuất, chọn lối Giảng viên và đăng nhập bằng một tài
            khoản Google khác. Cần giữ tài khoản này thì liên hệ Quản trị viên Đại học Đà Nẵng.
          </p>
        </Notice>
      )}
      {state.kind !== "verify" && (
        <Link
          href={{ pathname: "/home" }}
          prefetch={false}
          className={`${actionStyles("secondary")} self-start`}
        >
          Về trang chủ
        </Link>
      )}
    </section>
  );
}

function RequestCard({
  state,
}: {
  readonly state: Extract<LecturerLinkState, { kind: "request" }>;
}) {
  const router = useRouter();
  const [isSending, setIsSending] = useState(false);
  const [problem, setProblem] = useState<ApiProblem | null>(null);

  async function send() {
    if (isSending) return;
    setIsSending(true);
    setProblem(null);
    const result = await sendStaffRoleRequest().finally(() => setIsSending(false));
    if (result.ok) router.refresh();
    else setProblem(result.problem);
  }

  return (
    <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-5 shadow-sm">
      {state.rejectedReason !== null && (
        <ErrorAlert
          blocking={false}
          title="Yêu cầu trước bị từ chối"
          message={state.rejectedReason}
          hint="Bạn gửi lại được sau khi xử lý lý do trên."
        />
      )}
      <p className="text-text">
        Email <strong className="font-semibold break-all">{state.schoolEmail}</strong> đã được xác
        minh. Quản trị viên Đại học Đà Nẵng cần xác nhận bạn là giảng viên trước khi mở khu Giảng
        viên.
      </p>
      {problem && (
        <ErrorAlert
          message={problem.message}
          hint={problem.hint}
          correlationId={problem.correlationId}
        />
      )}
      <Button className="self-start" loading={isSending} onClick={() => void send()}>
        Gửi yêu cầu
      </Button>
    </div>
  );
}

function VerifyForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [problem, setProblem] = useState<ApiProblem | null>(null);
  const [busy, setBusy] = useState<"sending" | "verifying" | null>(null);
  const [resendSeconds, setResendSeconds] = useState(0);
  const inFlight = useRef(false);

  const isCoolingDown = resendSeconds > 0;
  useEffect(() => {
    if (!isCoolingDown) return undefined;
    const timer = setInterval(() => setResendSeconds((value) => Math.max(value - 1, 0)), 1000);
    return () => clearInterval(timer);
  }, [isCoolingDown]);

  async function sendCode() {
    if (inFlight.current) return;
    const target = email.trim();
    setProblem(null);
    if (!EMAIL_PATTERN.test(target)) {
      setEmailError("Nhập email cán bộ do trường cấp, ví dụ ten@dut.udn.vn.");
      return;
    }
    setEmailError(null);
    inFlight.current = true;
    setBusy("sending");
    try {
      const sent = await requestSchoolEmailOtp(target, { forStaffRole: true });
      setSentTo(target);
      setCode("");
      setCodeError(null);
      setResendSeconds(sent.resendAfterSeconds);
    } catch (error) {
      if (isClientApiError(error) && error.retryAfterSeconds !== null) {
        setResendSeconds(error.retryAfterSeconds);
      }
      setProblem(toProblem(error));
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  async function verifyCode(schoolEmail: string) {
    if (inFlight.current) return;
    setProblem(null);
    if (!OTP_PATTERN.test(code)) {
      setCodeError("Mã OTP phải gồm đúng 6 chữ số.");
      return;
    }
    setCodeError(null);
    inFlight.current = true;
    setBusy("verifying");
    try {
      const verified = await verifySchoolEmailOtp({ schoolEmail, code });
      if (verified.systemRole === "STAFF") {
        // Làm mới để thanh điều hướng nhận vai trò mới.
        router.replace(LECTURER_HOME_PATH);
        router.refresh();
        return;
      }
      // Trường dùng chung tên miền: gửi yêu cầu luôn. Lỗi thì trang tải lại vẫn hiện nút gửi.
      await sendStaffRoleRequest();
      router.refresh();
    } catch (error) {
      setProblem(toProblem(error));
    }
    inFlight.current = false;
    setBusy(null);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sentTo === null) void sendCode();
    else void verifyCode(sentTo);
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="flex flex-col gap-4 rounded-md border border-border bg-surface p-5 shadow-sm"
    >
      {sentTo === null ? (
        <TextField
          label="Email cán bộ của trường"
          type="email"
          required
          autoComplete="email"
          placeholder="ten@dut.udn.vn"
          hint="Trường dùng chung một tên miền cho sinh viên và giảng viên thì Quản trị viên sẽ duyệt thêm một bước."
          value={email}
          error={emailError}
          disabled={busy !== null}
          onChange={(event) => {
            setEmail(event.target.value);
            setEmailError(null);
          }}
        />
      ) : (
        <>
          <p role="status" className="text-text">
            Mã OTP đã gửi tới <strong className="font-semibold break-all">{sentTo}</strong>, có hiệu
            lực trong 10 phút.
          </p>
          <TextField
            label="Mã OTP 6 số trong email"
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            hint="Chưa thấy sau 1 phút thì kiểm tra cả thư mục Spam."
            value={code}
            error={codeError}
            disabled={busy !== null}
            inputClassName="font-mono tracking-[0.2em]"
            onChange={(event) => {
              setCode(event.target.value.replace(/\D+/g, "").slice(0, 6));
              setCodeError(null);
            }}
          />
        </>
      )}
      {problem && (
        <ErrorAlert
          message={problem.message}
          hint={problem.hint}
          correlationId={problem.correlationId}
        />
      )}
      {sentTo === null ? (
        <Button
          type="submit"
          className="self-start"
          loading={busy === "sending"}
          disabledReason={
            isCoolingDown ? `Gửi lại sau ${formatRetryAfterDuration(resendSeconds)}` : undefined
          }
        >
          Gửi mã OTP
        </Button>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            loading={busy === "verifying"}
            disabledReason={busy === "sending" ? "Đang gửi mã" : undefined}
          >
            Xác nhận mã
          </Button>
          <Button
            variant="secondary"
            loading={busy === "sending"}
            disabledReason={
              busy === "verifying"
                ? "Đang xác nhận mã"
                : isCoolingDown
                  ? `Gửi lại sau ${formatRetryAfterDuration(resendSeconds)}`
                  : undefined
            }
            onClick={() => void sendCode()}
          >
            Gửi lại mã
          </Button>
          <Button
            variant="text"
            disabledReason={busy === null ? undefined : "Đang xử lý"}
            onClick={() => {
              setSentTo(null);
              setCode("");
              setProblem(null);
            }}
          >
            Đổi email
          </Button>
        </div>
      )}
    </form>
  );
}
