"use client";
// Màn hình SC-41: Nhận lời mời (/invitations/[token]) dùng chung cho Giám khảo, Thành viên BTC
// (và dự phòng Cố vấn chuyên môn). Hiển thị bản xem trước an toàn trước khi đăng nhập (API-166);
// chỉ chấp nhận khi người dùng chủ động nhấn nút (API-81). Không ghi log hoặc lộ token.
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Button, ErrorAlert, Icon, NotFoundState } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";
import {
  acceptInvitation,
  fetchSession,
  isClientApiError,
  previewInvitation,
  type InvitationKind,
  type InvitationPreviewResponse,
} from "@/lib/judging/api-client";
import {
  describeInvitationKind,
  describeJudgingMutationError,
  postAcceptDestination,
} from "@/lib/judging/view-models";
import { disablePushBeforeLogout } from "@/lib/push/client";
import { ensureCsrfToken, resetClientCsrfCache } from "@/lib/teams/api-client";

import {
  accountInitial,
  describeExpiry,
  invitationBadgeLabel,
  invitationNextStepSentence,
  type ExpiryDisplay,
} from "./invitation-display";

export interface InvitationAcceptViewProps {
  readonly token: string;
}

type SessionState =
  | { readonly status: "loading" }
  | { readonly status: "guest" }
  | {
      readonly status: "authenticated";
      readonly fullName: string;
      readonly email: string;
      readonly consentRequired: boolean;
    };

interface PreviewError {
  readonly title: string;
  readonly message: string;
  readonly hint: string;
  readonly correlationId: string | null;
  readonly invalid: boolean;
}

interface AcceptError {
  readonly title: string;
  readonly message: string;
  readonly hint: string;
  readonly correlationId: string | null;
  readonly requireLogin: boolean;
}

type LoadResult = {
  readonly preview: InvitationPreviewResponse | null;
  readonly previewError: PreviewError | null;
  readonly session: SessionState;
};

/** Một lần tải dùng chung cho lần đầu và nút Thử lại: xem trước lời mời và phiên song song. */
async function loadInvitation(token: string): Promise<LoadResult> {
  const [previewResult, sessionResult] = await Promise.allSettled([
    previewInvitation(token),
    fetchSession({ forceRefresh: true }),
  ]);

  let preview: InvitationPreviewResponse | null = null;
  let previewError: PreviewError | null = null;
  if (previewResult.status === "fulfilled") {
    preview = previewResult.value;
  } else {
    const error: unknown = previewResult.reason;
    if (isClientApiError(error)) {
      previewError = {
        ...describeJudgingMutationError(error, "accept"),
        correlationId: error.correlationId,
        // Đường dẫn bị cắt hoặc sửa ký tự không qua được kiểm tra dạng mã: người nhận cũng cần lời mời mới.
        invalid: error.errorCode === "INVITATION_INVALID" || error.errorCode === "VALIDATION_ERROR",
      };
    } else {
      previewError = {
        title: "Chưa mở được lời mời",
        message: "Không thể kết nối tới máy chủ để kiểm tra lời mời.",
        hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
        correlationId: null,
        invalid: false,
      };
    }
  }

  const session: SessionState =
    sessionResult.status === "fulfilled"
      ? {
          status: "authenticated",
          fullName: sessionResult.value.user.fullName,
          email: sessionResult.value.user.email,
          consentRequired: sessionResult.value.consentRequired,
        }
      : { status: "guest" };

  return { preview, previewError, session };
}

/** API-04 lấy mã CSRF rồi API-05 thu hồi phiên. Phiên đã hết (401) cũng coi như đã đăng xuất. */
async function signOut(): Promise<void> {
  let csrfToken: string;
  try {
    csrfToken = await ensureCsrfToken(fetch, true);
  } catch (error: unknown) {
    if (isClientApiError(error) && error.statusCode === 401) return;
    throw error;
  }
  await disablePushBeforeLogout(csrfToken);
  const response = await fetch("/api/v1/auth/logout", {
    method: "POST",
    cache: "no-store",
    headers: { "x-csrf-token": csrfToken },
  });
  if (!response.ok && response.status !== 401) throw new Error("logout failed");
}

export function InvitationAcceptView({ token }: InvitationAcceptViewProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<InvitationPreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState<PreviewError | null>(null);
  const [session, setSession] = useState<SessionState>({ status: "loading" });
  const [accepting, setAccepting] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [acceptError, setAcceptError] = useState<AcceptError | null>(null);
  const [switchState, setSwitchState] = useState<"idle" | "busy" | "failed">("idle");
  const [loadedAt, setLoadedAt] = useState(0);

  const inFlightRef = useRef(false);
  const returnToPath = `/invitations/${token}`;

  const applyResult = useCallback((result: LoadResult) => {
    setPreview(result.preview);
    setPreviewError(result.previewError);
    setSession(result.session);
    setLoadedAt(Date.now());
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void loadInvitation(token).then((result) => {
      if (active) applyResult(result);
    });
    return () => {
      active = false;
    };
  }, [token, applyResult]);

  function handleRetry() {
    setLoading(true);
    void loadInvitation(token).then(applyResult);
  }

  async function handleAccept() {
    if (inFlightRef.current || accepting || preview === null) return;
    inFlightRef.current = true;
    setAccepting(true);
    setAcceptError(null);
    try {
      await acceptInvitation(token);
      setAccepted(true);
    } catch (error: unknown) {
      if (isClientApiError(error)) {
        setAcceptError({
          ...describeJudgingMutationError(error, "accept"),
          correlationId: error.correlationId,
          requireLogin:
            error.errorCode === "UNAUTHENTICATED" || error.errorCode === "CONSENT_REQUIRED",
        });
      } else {
        setAcceptError({
          title: "Chưa chấp nhận được lời mời",
          message: "Không thể kết nối tới máy chủ.",
          hint: "Kiểm tra kết nối mạng rồi thử lại.",
          correlationId: null,
          requireLogin: false,
        });
      }
    } finally {
      inFlightRef.current = false;
      setAccepting(false);
    }
  }

  async function handleSwitchAccount() {
    if (switchState === "busy") return;
    setSwitchState("busy");
    try {
      await signOut();
      resetClientCsrfCache();
      // Đăng nhập lại rồi quay về đúng lời mời này; refresh để khung trang đọc lại phiên.
      router.push(`/login?returnTo=${encodeURIComponent(returnToPath)}` as Route);
      router.refresh();
    } catch {
      setSwitchState("failed");
    }
  }

  if (loading) return <InvitationSkeleton />;

  if (preview === null) {
    return (
      <InvitationUnavailable
        error={
          previewError ?? {
            title: "Lời mời không còn hiệu lực",
            message: "",
            hint: "",
            correlationId: null,
            invalid: true,
          }
        }
        onRetry={handleRetry}
      />
    );
  }

  if (accepted) return <InvitationAccepted preview={preview} />;

  return (
    <InvitationCard
      preview={preview}
      session={session}
      returnToPath={returnToPath}
      accepting={accepting}
      acceptError={acceptError}
      switchState={switchState}
      nowMs={loadedAt}
      onAccept={() => void handleAccept()}
      onSwitchAccount={() => void handleSwitchAccount()}
    />
  );
}

const SHELL = "mx-auto flex w-full max-w-xl flex-col gap-6";
const CARD = "flex flex-col gap-6 rounded-md border border-border bg-surface p-5 shadow-sm sm:p-6";
/** Cùng một bố cục nút ở mọi trạng thái: kéo hết bề ngang trên điện thoại, bề rộng tự nhiên trên máy tính. */
const ACTIONS = "flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center";
const ACTION_ITEM = "w-full sm:w-auto";
const NOTE = "flex items-start gap-2 rounded-md p-3 text-sm";
const PULSE =
  "animate-[pulse_1.5s_ease-in-out_3] rounded-sm bg-surface-sunken motion-reduce:animate-none";

/** Khung xương cùng bố cục với thẻ lời mời: nhãn loại, tên, bảng thông tin, câu dặn và nút. */
export function InvitationSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className={SHELL}>
      <span className="sr-only">Đang kiểm tra lời mời</span>
      <div aria-hidden="true" className={CARD}>
        <div className="flex flex-col gap-3">
          <div className={cx(PULSE, "h-6 w-40")} />
          <div className={cx(PULSE, "h-8 w-3/4 rounded-md")} />
        </div>
        <div className="flex flex-col gap-3 rounded-md border border-border p-4">
          <div className={cx(PULSE, "h-5 w-2/3")} />
          <div className={cx(PULSE, "h-5 w-1/2")} />
          <div className={cx(PULSE, "h-5 w-3/5")} />
        </div>
        <div className={cx(PULSE, "h-4 w-full")} />
        <div className={cx(PULSE, "h-11 w-full rounded-md sm:w-48")} />
      </div>
    </div>
  );
}

export function InvitationUnavailable({
  error,
  onRetry,
}: {
  readonly error: PreviewError;
  readonly onRetry: () => void;
}) {
  if (!error.invalid) {
    return (
      <section className={cx(SHELL, "ui-enter")}>
        <h1 className="text-2xl font-semibold text-text">Nhận lời mời</h1>
        <ErrorAlert
          title={error.title}
          message={error.message}
          hint={error.hint}
          correlationId={error.correlationId}
          onRetry={onRetry}
        />
        <div className={ACTIONS}>
          <Link href="/" className={cx(actionStyles("secondary"), ACTION_ITEM)}>
            Về trang chủ
          </Link>
        </div>
      </section>
    );
  }
  return (
    <section className={cx(SHELL, "ui-enter")}>
      <NotFoundState
        headingLevel={1}
        title="Lời mời này không còn hiệu lực"
        description={
          <>
            Lời mời có thể đã hết hạn, đã được dùng, đã bị thu hồi hoặc đường dẫn bị thiếu ký tự.
            Hãy mở lại đường dẫn trong email, hoặc nhờ Ban tổ chức gửi lời mời mới tới đúng email
            của bạn.
          </>
        }
        backHref="/"
        backLabel="Về trang chủ"
      />
    </section>
  );
}

export function InvitationAccepted({ preview }: { readonly preview: InvitationPreviewResponse }) {
  const kindInfo = describeInvitationKind(preview.kind);
  const nextStep = postAcceptDestination(preview.kind);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  return (
    <section className={SHELL}>
      <div role="status" className={cx(CARD, "ui-pop border-success")}>
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-success-subtle text-success"
          >
            <Icon name="check" className="size-5" />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="text-2xl font-semibold text-text focus:outline-none"
            >
              Đã chấp nhận lời mời
            </h1>
            <p className="text-muted">
              Bạn đã tham gia{" "}
              <strong className="font-semibold text-text">{preview.targetName}</strong> với vai trò{" "}
              <strong className="font-semibold text-text">{kindInfo.label}</strong>.
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-1 rounded-md bg-surface-page p-4">
          <p className="text-sm font-semibold text-text">Việc tiếp theo</p>
          <p className="text-sm text-text">{nextStep.note}</p>
        </div>
        <div className={ACTIONS}>
          <Link
            href={{ pathname: nextStep.href }}
            className={cx(actionStyles("cta"), "group", ACTION_ITEM)}
          >
            {nextStep.label}
            <Icon
              name="arrow-right"
              className="transition-transform duration-(--duration-fast) motion-safe:group-hover:translate-x-1"
            />
          </Link>
          <Link href="/" className={cx(actionStyles("secondary"), ACTION_ITEM)}>
            Về trang chủ
          </Link>
        </div>
      </div>
    </section>
  );
}

export interface InvitationCardProps {
  readonly preview: InvitationPreviewResponse;
  readonly session: SessionState;
  /** Đường dẫn của chính lời mời này, để đăng nhập xong quay lại đúng chỗ. */
  readonly returnToPath: string;
  readonly accepting?: boolean;
  readonly acceptError?: AcceptError | null;
  readonly switchState?: "idle" | "busy" | "failed";
  /** Mốc giờ lúc tải lời mời, để báo sắp hết hạn. */
  readonly nowMs: number;
  readonly onAccept?: () => void;
  readonly onSwitchAccount?: () => void;
}

const EXPIRY_TONE: Record<ExpiryDisplay["tone"], string> = {
  normal: "text-text",
  warning: "font-medium text-warning",
  expired: "font-medium text-danger",
};

/**
 * Thẻ lời mời theo mẫu lời mời vào không gian làm việc: ai/cái gì (tên cuộc thi hoặc đơn vị), vai trò
 * và quyền, hạn, tài khoản đang dùng kèm lối đổi tài khoản, và một nút chính duy nhất.
 */
export function InvitationCard({
  preview,
  session,
  returnToPath,
  accepting = false,
  acceptError = null,
  switchState = "idle",
  nowMs,
  onAccept,
  onSwitchAccount,
}: InvitationCardProps) {
  const kindInfo = describeInvitationKind(preview.kind);
  const expiry = describeExpiry(preview.expiresAt, nowMs);
  const loginLink = { pathname: "/login", query: { returnTo: returnToPath } } as const;

  return (
    <section className={SHELL}>
      <div className={cx(CARD, "ui-enter")}>
        <div className="flex flex-col items-start gap-2">
          <KindTag kind={preview.kind} />
          <h1 className="text-2xl font-semibold break-words text-text">{preview.targetName}</h1>
        </div>

        <dl className="flex flex-col gap-3 rounded-md border border-border bg-surface-page p-4">
          <div className="flex flex-col gap-1 sm:flex-row sm:gap-4">
            <dt className="shrink-0 text-sm text-muted sm:w-28">Vai trò</dt>
            <dd className="flex min-w-0 flex-col gap-1">
              <span className="font-semibold text-text">{kindInfo.label}</span>
              <span className="text-sm text-muted">{kindInfo.roleSummary}</span>
            </dd>
          </div>
          <div className="flex flex-col gap-1 sm:flex-row sm:gap-4">
            <dt className="shrink-0 text-sm text-muted sm:w-28">Hiệu lực đến</dt>
            <dd className="flex min-w-0 flex-col gap-1">
              <span className="font-semibold text-text tabular-nums">{expiry.label}</span>
              {expiry.timeLeft !== null && (
                <span
                  className={cx("inline-flex items-center gap-1 text-sm", EXPIRY_TONE[expiry.tone])}
                >
                  <Icon name={expiry.tone === "normal" ? "clock" : "alert"} />
                  {expiry.timeLeft}
                </span>
              )}
            </dd>
          </div>
        </dl>

        <p className="text-muted">{invitationNextStepSentence(preview.kind)}</p>

        {acceptError !== null && (
          <ErrorAlert
            title={acceptError.title}
            message={acceptError.message}
            hint={acceptError.hint}
            correlationId={acceptError.correlationId}
          />
        )}

        {session.status === "authenticated" ? (
          <AccountRow
            fullName={session.fullName}
            email={session.email}
            switchState={switchState}
            onSwitchAccount={onSwitchAccount}
          />
        ) : session.status === "guest" ? (
          <p className={cx(NOTE, "bg-info-subtle text-text")}>
            <Icon name="info" className="mt-1 shrink-0 text-info" />
            <span>
              Đăng nhập bằng đúng email nhận lời mời (email Đại học Đà Nẵng hoặc email Google cá
              nhân). Đăng nhập xong, bạn quay lại trang này để chấp nhận.
            </span>
          </p>
        ) : null}

        {session.status === "authenticated" && session.consentRequired && (
          <p className={cx(NOTE, "bg-warning-subtle text-warning")}>
            <Icon name="alert" className="mt-1 shrink-0" />
            <span>
              Tài khoản này cần đồng ý cho xử lý dữ liệu cá nhân trước khi chấp nhận lời mời.
            </span>
          </p>
        )}

        <div className={ACTIONS}>
          {session.status === "guest" ? (
            <Link href={loginLink} className={cx(actionStyles("cta"), ACTION_ITEM)}>
              Đăng nhập để chấp nhận
            </Link>
          ) : session.status === "authenticated" && session.consentRequired ? (
            <Link href={loginLink} className={cx(actionStyles("cta"), ACTION_ITEM)}>
              Hoàn tất chấp thuận và quay lại
            </Link>
          ) : session.status === "authenticated" ? (
            <>
              <Button variant="cta" className={ACTION_ITEM} loading={accepting} onClick={onAccept}>
                {accepting ? "Đang chấp nhận…" : "Chấp nhận lời mời"}
              </Button>
              {acceptError?.requireLogin && (
                <Link href={loginLink} className={cx(actionStyles("secondary"), ACTION_ITEM)}>
                  Đăng nhập lại
                </Link>
              )}
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** Nhãn phân loại lời mời: xám trung tính như thẻ phân loại, không phải huy hiệu trạng thái. */
function KindTag({ kind }: { readonly kind: InvitationKind }) {
  return (
    <span className="inline-flex w-fit items-center gap-1 rounded-sm bg-surface-sunken px-2 py-1 text-sm font-medium text-muted">
      <Icon name="inbox" />
      {invitationBadgeLabel(kind)}
    </span>
  );
}

function AccountRow({
  fullName,
  email,
  switchState,
  onSwitchAccount,
}: {
  readonly fullName: string;
  readonly email: string;
  readonly switchState: "idle" | "busy" | "failed";
  readonly onSwitchAccount?: () => void;
}): ReactNode {
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border p-4">
      <div className="flex flex-wrap items-center gap-3">
        {/* Giữ ít nhất 14rem cho tên và email; màn hẹp hơn thì nút xuống hàng dưới. */}
        <div className="flex min-w-0 grow basis-56 items-center gap-3">
          <span
            aria-hidden="true"
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-sunken font-semibold text-text"
          >
            {accountInitial(fullName, email)}
          </span>
          <p className="flex min-w-0 flex-1 flex-col text-sm">
            <span className="text-muted">Đang đăng nhập bằng</span>
            <span className="font-semibold text-text">{fullName}</span>
            <span className="break-all text-text">{email}</span>
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          loading={switchState === "busy"}
          onClick={onSwitchAccount}
        >
          {switchState === "busy" ? "Đang đăng xuất…" : "Dùng tài khoản khác"}
        </Button>
      </div>
      <p className="text-sm text-muted">
        Lời mời gửi tới email nào thì cần đăng nhập đúng tài khoản đó.
      </p>
      {switchState === "failed" && (
        <p role="alert" className="flex items-start gap-2 text-sm text-danger">
          <Icon name="alert" className="mt-1 shrink-0" />
          Chưa đăng xuất được. Kiểm tra kết nối rồi thử lại.
        </p>
      )}
    </div>
  );
}
