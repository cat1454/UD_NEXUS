"use client";
// Các thẻ của màn hình SC-05 (T-040): đăng nhập Google, chấp thuận dữ liệu, tài khoản bị đình chỉ,
// đã đăng nhập. Chỉ nhận dữ liệu và hàm xử lý qua props; việc gọi API nằm ở `login-screen.tsx`.
import Link from "next/link";
import { APPEAL_PATH } from "@/lib/appeal";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { ConsentPurpose } from "@ud-nexus/core";

import { Button, ErrorAlert, Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";

import {
  CONSENT_ITEMS,
  GOOGLE_ACCOUNT_URL,
  LECTURER_LINK_PATH,
  LOGIN_PATH,
  PRIVACY_POLICY_PATH,
  RECEIVED_INVITATIONS_PATH,
  googleStartUrl,
  type LoginAudience,
  type LoginError,
  type Problem,
} from "./login-logic";

const CARD = "rounded-lg border border-border bg-surface p-5 shadow-sm md:p-6";
const TEXT_LINK = "inline-flex min-h-target items-center font-medium text-primary underline";

export function LoginCard({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <div className={CARD} aria-busy={busy || undefined}>
      {children}
    </div>
  );
}

interface StepsProps {
  /** `0` khi chưa biết phiên đang ở bước nào (đang tải): giữ chỗ nhưng không đánh dấu bước nào. */
  readonly current: 0 | 1 | 2;
  readonly audience?: LoginAudience;
}

const STEPS = ["Đăng nhập bằng Google", "Chấp thuận dữ liệu cá nhân"] as const;
const LECTURER_STEPS = [...STEPS, "Xác minh email cán bộ"] as const;

/** Các bước của luồng; bước đang ở có `aria-current="step"` và chữ đậm (không chỉ đổi màu). */
export function LoginSteps({ current, audience = "student" }: StepsProps) {
  const steps = audience === "lecturer" ? LECTURER_STEPS : STEPS;
  return (
    <ol className="mb-5 flex items-center gap-2 text-sm" aria-label="Các bước">
      {steps.map((label, index) => {
        const stepNumber = index + 1;
        const isCurrent = stepNumber === current;
        const isDone = current > 0 && stepNumber < current;
        return (
          <li
            key={label}
            aria-current={isCurrent ? "step" : undefined}
            className={cx(
              "flex min-w-0 items-center gap-2",
              index < steps.length - 1 ? "flex-1" : "shrink-0",
            )}
          >
            <span
              className={cx(
                "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                isDone
                  ? "bg-success-subtle text-success"
                  : isCurrent
                    ? "bg-primary text-white"
                    : "border border-border-control bg-surface text-muted",
              )}
            >
              {isDone && <Icon name="check" className="size-3.5" />}
              <span className={isDone ? "sr-only" : undefined}>{stepNumber}</span>
              <span className="sr-only">. </span>
            </span>
            <span
              className={cx(
                "text-xs sm:text-sm",
                isCurrent ? "font-semibold text-primary" : "text-muted",
              )}
            >
              {label}
            </span>
            {index < steps.length - 1 && (
              <span aria-hidden="true" className="h-px min-w-2 flex-1 bg-border" />
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Biểu tượng chữ G nhiều màu theo hướng dẫn nút đăng nhập của Google. */
function GoogleMark() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 48 48" className="size-5 shrink-0">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

function GoogleAccountLink() {
  return (
    <>
      {" "}
      <a href={GOOGLE_ACCOUNT_URL} target="_blank" rel="noopener noreferrer" className={TEXT_LINK}>
        Mở tài khoản Google<span className="sr-only"> (mở trong tab mới)</span>
      </a>
    </>
  );
}

const AUDIENCES = [
  { value: "student", label: "Sinh viên" },
  { value: "lecturer", label: "Giảng viên" },
] as const;

/** Hai lối vào là hai địa chỉ riêng nên gửi liên kết hay bấm Quay lại đều giữ đúng lối. */
function AudienceSwitch({ current }: { readonly current: LoginAudience }) {
  return (
    <nav
      aria-label="Bạn là"
      className="mb-5 grid grid-cols-2 gap-1 rounded-md bg-surface-sunken p-1"
    >
      {AUDIENCES.map(({ value, label }) => (
        <Link
          key={value}
          href={{
            pathname: LOGIN_PATH,
            ...(value === "lecturer" ? { query: { returnTo: LECTURER_LINK_PATH } } : {}),
          }}
          replace
          prefetch={false}
          aria-current={value === current ? "page" : undefined}
          className={cx(
            "inline-flex min-h-touch items-center justify-center rounded-md px-3 text-center font-medium",
            value === current
              ? "bg-surface text-primary shadow-sm"
              : "text-muted hover:text-primary-hover",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

const SIGN_IN_COPY: Readonly<Record<LoginAudience, { title: string; description: string }>> = {
  student: {
    title: "Đăng nhập vào UD_NEXUS",
    description:
      "Lần đầu đăng nhập, hệ thống tự tạo tài khoản. Email trường dùng Google nhận huy hiệu ngay, email khác xác minh bằng mã OTP gửi về email trường.",
  },
  lecturer: {
    title: "Đăng nhập dành cho giảng viên",
    description:
      "Dùng tài khoản Google bất kỳ, kể cả Gmail cá nhân. Lần đầu, bạn nhập email cán bộ của trường và mã OTP để vào khu Giảng viên.",
  },
};

interface SignInCardProps {
  readonly audience?: LoginAudience;
  readonly error: LoginError | null;
  /** Lỗi từ hành động khác (vd. phiên hết hạn khi đang chấp thuận), hiển thị thay cho `error`. */
  readonly notice?: Problem | null;
  readonly isRedirecting: boolean;
  readonly onSignIn: () => void;
}

export function SignInCard({
  audience = "student",
  error,
  notice,
  isRedirecting,
  onSignIn,
}: SignInCardProps) {
  const copy = SIGN_IN_COPY[audience];
  const problem = notice ?? error;
  const hint =
    error?.kind === "email-not-verified" && !notice ? (
      <>
        {error.hint}
        <GoogleAccountLink />
      </>
    ) : (
      problem?.hint
    );
  return (
    <LoginCard busy={isRedirecting}>
      <AudienceSwitch current={audience} />
      <h1 className="text-2xl">{copy.title}</h1>
      <p className="mt-2 mb-5 text-muted">{copy.description}</p>
      {problem && (
        <ErrorAlert
          className="mb-5"
          blocking={error?.kind !== "cancelled" || Boolean(notice)}
          title={problem.title}
          message={problem.message}
          hint={hint}
          correlationId={problem.correlationId}
          onRetry={error && error.kind !== "cancelled" && !notice ? onSignIn : undefined}
          retrying={isRedirecting}
        />
      )}
      <Button variant="secondary" className="w-full" loading={isRedirecting} onClick={onSignIn}>
        {!isRedirecting && <GoogleMark />}
        {isRedirecting ? "Đang chuyển hướng sang Google…" : "Đăng nhập với Google"}
      </Button>
      <p className="mt-4 text-sm text-muted">
        Ở bước 2 bạn chọn dữ liệu cho phép sử dụng, theo Luật 91/2025/QH15. Xem{" "}
        <Link href={{ pathname: PRIVACY_POLICY_PATH }} prefetch={false} className={TEXT_LINK}>
          Chính sách dữ liệu cá nhân
        </Link>
        .
      </p>
      <p className="mt-4 border-t border-border pt-4 text-sm text-muted">
        <strong className="font-semibold text-text">
          Được mời vào Ban tổ chức, làm giám khảo hoặc cố vấn?
        </strong>{" "}
        Đăng nhập bằng đúng email nhận lời mời.{" "}
        <a href={googleStartUrl(RECEIVED_INVITATIONS_PATH)} className={TEXT_LINK}>
          Đăng nhập và xem lời mời
        </a>
      </p>
    </LoginCard>
  );
}

interface ConsentCardProps {
  readonly audience?: LoginAudience;
  readonly isSubmitting: boolean;
  readonly problem: Problem | null;
  readonly onSubmit: (chosen: ReadonlySet<ConsentPurpose>) => void;
  readonly onRetry?: () => void;
  readonly isRetrying?: boolean;
}

export function ConsentCard({
  audience = "student",
  isSubmitting,
  problem,
  onSubmit,
  onRetry,
  isRetrying,
}: ConsentCardProps) {
  const [chosen, setChosen] = useState<ReadonlySet<ConsentPurpose>>(new Set());
  const baseId = useId();

  function toggle(purpose: ConsentPurpose, isOn: boolean) {
    const next = new Set(chosen);
    if (isOn) next.add(purpose);
    else next.delete(purpose);
    setChosen(next);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isSubmitting) onSubmit(chosen);
  }

  return (
    <LoginCard busy={isSubmitting}>
      <h1 className="text-2xl">Chấp thuận sử dụng dữ liệu</h1>
      <p className="mt-2 mb-5 text-muted">Theo Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15.</p>
      {problem && (
        <ErrorAlert
          className="mb-5"
          message={problem.message}
          hint={problem.hint}
          correlationId={problem.correlationId}
          onRetry={onRetry}
          retrying={isRetrying}
        />
      )}
      <form onSubmit={handleSubmit} noValidate>
        <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
          <legend className="mb-3 p-0 text-sm font-semibold">Mục đích sử dụng dữ liệu</legend>
          {CONSENT_ITEMS.filter(
            // Giảng viên không có mã số sinh viên nên không hỏi mục này.
            (item) => audience === "student" || item.purpose !== "STUDENT_CODE",
          ).map((item) => {
            const descriptionId = `${baseId}-${item.purpose}`;
            return (
              <div key={item.purpose} className="rounded-md border border-border-control p-3">
                <div className="flex items-start justify-between gap-3">
                  <label className="flex min-h-target flex-1 cursor-pointer items-start gap-3 font-medium">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-6 shrink-0 accent-primary"
                      checked={item.required || chosen.has(item.purpose)}
                      disabled={item.required || isSubmitting}
                      aria-describedby={descriptionId}
                      onChange={(event) => toggle(item.purpose, event.target.checked)}
                    />
                    <span>{item.label}</span>
                  </label>
                  {item.required && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-surface-sunken px-2 py-0.5 text-xs font-medium text-muted">
                      <Icon name="lock" className="size-3.5" />
                      Bắt buộc
                    </span>
                  )}
                </div>
                <p id={descriptionId} className="mt-1 pl-9 text-sm text-muted">
                  {item.description}
                </p>
              </div>
            );
          })}
        </fieldset>
        <p className="my-4">
          <Link
            href={{ pathname: PRIVACY_POLICY_PATH }}
            prefetch={false}
            target="_blank"
            rel="noopener noreferrer"
            className={TEXT_LINK}
          >
            Xem chính sách đầy đủ<span className="sr-only"> (mở trong tab mới)</span>
          </Link>
        </p>
        <Button type="submit" variant="cta" className="w-full" loading={isSubmitting}>
          Đồng ý và tiếp tục
        </Button>
        <p className="mt-3 text-sm text-muted">
          Bạn thu hồi được bất kỳ lúc nào tại Hồ sơ → Quyền dữ liệu.
        </p>
      </form>
    </LoginCard>
  );
}

export function SuspendedCard() {
  return (
    <LoginCard>
      <h1 className="mb-4 text-2xl">Tài khoản của bạn</h1>
      <ErrorAlert
        title="Tài khoản đang bị đình chỉ"
        message="Bạn chưa thể sử dụng các chức năng khác trong thời gian đình chỉ."
        hint={
          <>
            Bạn có thể xem quyết định đình chỉ và gửi khiếu nại tại{" "}
            <Link className={TEXT_LINK} href={{ pathname: APPEAL_PATH }} prefetch={false}>
              Xử lý vi phạm và khiếu nại
            </Link>
            .
          </>
        }
      />
    </LoginCard>
  );
}

export function SignedInCard({ returnTo }: { readonly returnTo: string }) {
  return (
    <LoginCard busy>
      <h1 className="text-2xl">Bạn đã đăng nhập</h1>
      <p role="status" className="mt-2 mb-4 text-muted">
        Đang chuyển bạn về trang trước đó…
      </p>
      <a href={returnTo} className={TEXT_LINK}>
        Tiếp tục nếu trang không tự chuyển
      </a>
    </LoginCard>
  );
}

export function LoginLoadingCard() {
  return (
    <LoginCard busy>
      <h1 className="sr-only">Đăng nhập vào UD_NEXUS</h1>
      <div role="status" aria-live="polite">
        <span className="sr-only">Đang kiểm tra phiên đăng nhập</span>
        <div aria-hidden="true" className="flex flex-col gap-4">
          <div className="h-8 w-3/4 animate-[pulse_1.5s_ease-in-out_3] rounded-md bg-surface-sunken motion-reduce:animate-none" />
          <div className="h-16 w-full animate-[pulse_1.5s_ease-in-out_3] rounded-md bg-surface-sunken motion-reduce:animate-none" />
          <div className="h-11 w-full animate-[pulse_1.5s_ease-in-out_3] rounded-md bg-surface-sunken motion-reduce:animate-none" />
        </div>
      </div>
    </LoginCard>
  );
}

export function SessionFailedCard({
  problem,
  onRetry,
}: {
  readonly problem: Problem;
  readonly onRetry: () => void;
}) {
  return (
    <LoginCard>
      <h1 className="mb-4 text-2xl">Đăng nhập vào UD_NEXUS</h1>
      <ErrorAlert
        message={problem.message}
        hint={problem.hint}
        correlationId={problem.correlationId}
        onRetry={onRetry}
      />
    </LoginCard>
  );
}
