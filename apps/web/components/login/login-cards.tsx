"use client";
// Các thẻ của màn hình SC-05 (T-040): đăng nhập Google, chấp thuận dữ liệu, tài khoản bị đình chỉ,
// đã đăng nhập. Chỉ nhận dữ liệu và hàm xử lý qua props; việc gọi API nằm ở `login-screen.tsx`.
import Link from "next/link";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { ConsentPurpose } from "@ud-nexus/core";

import { Button, ErrorAlert, Icon } from "@/components/ui";

import {
  APPEALS_PATH,
  CONSENT_ITEMS,
  GOOGLE_ACCOUNT_URL,
  PRIVACY_POLICY_PATH,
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
  readonly current: 1 | 2;
}

/** Hai bước của luồng; bước đang ở có `aria-current="step"` và chữ đậm (không chỉ đổi màu). */
export function LoginSteps({ current }: StepsProps) {
  const steps = ["Đăng nhập bằng Google", "Chấp thuận dữ liệu cá nhân"] as const;
  return (
    <ol className="mb-5 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Các bước">
      {steps.map((label, index) => {
        const isCurrent = index + 1 === current;
        return (
          <li
            key={label}
            aria-current={isCurrent ? "step" : undefined}
            className={isCurrent ? "font-semibold text-primary" : "text-muted"}
          >
            {index + 1}. {label}
          </li>
        );
      })}
    </ol>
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

interface SignInCardProps {
  readonly error: LoginError | null;
  /** Lỗi từ hành động khác (vd. phiên hết hạn khi đang chấp thuận), hiển thị thay cho `error`. */
  readonly notice?: Problem | null;
  readonly isRedirecting: boolean;
  readonly onSignIn: () => void;
}

export function SignInCard({ error, notice, isRedirecting, onSignIn }: SignInCardProps) {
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
      <h1 className="text-2xl">Đăng nhập vào UD_NEXUS</h1>
      <p className="mt-2 mb-5 text-muted">
        Email Google Workspace thuộc tên miền ĐHĐN được cấp huy hiệu xác thực ngay. Email Google cá
        nhân xác minh nhanh bằng mã OTP 6 số gửi tới email trường ĐHĐN.
      </p>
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
      <Button className="w-full" loading={isRedirecting} onClick={onSignIn}>
        {isRedirecting ? "Đang chuyển hướng sang Google…" : "Đăng nhập với Google"}
      </Button>
    </LoginCard>
  );
}

interface ConsentCardProps {
  readonly isSubmitting: boolean;
  readonly problem: Problem | null;
  readonly onSubmit: (chosen: ReadonlySet<ConsentPurpose>) => void;
  readonly onRetry?: () => void;
  readonly isRetrying?: boolean;
}

export function ConsentCard({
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
          {CONSENT_ITEMS.map((item) => {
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
        message="Bạn vẫn đăng nhập được để xem quyết định và gửi khiếu nại một lần."
        hint="Bạn chưa dùng được các chức năng khác cho tới khi quyết định được xem xét."
      />
      <p className="mt-4">
        <Link
          href={{ pathname: APPEALS_PATH }}
          prefetch={false}
          className="inline-flex min-h-touch items-center rounded-md border border-border-control bg-surface px-4 font-medium hover:bg-surface-sunken"
        >
          Xem quyết định và khiếu nại
        </Link>
      </p>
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
