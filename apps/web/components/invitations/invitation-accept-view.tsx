"use client";
// Màn hình SC-41: Nhận lời mời (/invitations/[token]) dùng chung cho Giám khảo, Thành viên BTC
// (và dự phòng Cố vấn chuyên môn). Hiển thị bản xem trước an toàn trước khi đăng nhập (API-166);
// chỉ chấp nhận khi người dùng chủ động nhấn nút (API-81). Không ghi log hoặc lộ token.
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Button, ErrorAlert, Icon, LoadingSkeleton, NotFoundState } from "@/components/ui";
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
import { ensureCsrfToken, resetClientCsrfCache } from "@/lib/teams/api-client";

import {
  describeExpiry,
  invitationBadgeLabel,
  invitationNextStepSentence,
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
        invalid: error.errorCode === "INVITATION_INVALID",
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

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-xl">
        <LoadingSkeleton variant="card" count={1} label="Đang kiểm tra lời mời" />
      </div>
    );
  }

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

const SHELL = "mx-auto flex w-full max-w-xl flex-col gap-5";
const CARD = "flex flex-col gap-5 rounded-lg border border-border bg-surface p-5 shadow-sm sm:p-6";
/** Cùng một bố cục nút ở mọi trạng thái: kéo hết bề ngang trên điện thoại, bề rộng tự nhiên trên máy tính. */
const ACTIONS = "flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center";
const ACTION_ITEM = "w-full sm:w-auto";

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
            Lời mời có thể đã hết hạn, đã được dùng hoặc đã bị thu hồi. Hãy nhờ Ban tổ chức gửi lại
            lời mời mới.
            {error.correlationId !== null && error.correlationId.trim() !== "" && (
              <span className="mt-2 block text-sm">
                Mã tham chiếu:{" "}
                <code className="rounded-sm border border-border bg-surface-sunken px-1.5 py-0.5 font-mono text-text break-all">
                  {error.correlationId}
                </code>
              </span>
            )}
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
              Bạn đã tham gia <strong className="text-text">{preview.targetName}</strong> với vai
              trò <strong className="text-text">{kindInfo.label}</strong>.
            </p>
          </div>
        </div>
        <p className="rounded-md bg-surface-page p-3.5 text-sm text-text">
          <span className="font-semibold">Việc tiếp theo: </span>
          {nextStep.note}
        </p>
        <div className={ACTIONS}>
          <Link href={{ pathname: nextStep.href }} className={cx(actionStyles("cta"), ACTION_ITEM)}>
            {nextStep.label}
            <Icon name="arrow-right" />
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
          <KindBadge kind={preview.kind} />
          <h1 className="text-2xl font-semibold break-words text-text">{preview.targetName}</h1>
        </div>

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 rounded-md border border-border bg-surface-page p-4 text-sm">
          <dt className="text-muted">Vai trò</dt>
          <dd className="font-semibold text-text">{kindInfo.label}</dd>
          <dt className="text-muted">Hiệu lực đến</dt>
          <dd className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold text-text tabular-nums">
            {expiry.label}
            {expiry.soon && (
              <span className="inline-flex items-center gap-1 rounded-sm bg-warning-subtle px-2 py-0.5 text-xs font-semibold text-warning">
                <Icon name="clock" />
                Sắp hết hạn
              </span>
            )}
          </dd>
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
          <p className="rounded-md bg-info-subtle p-3.5 text-sm text-text">
            Đăng nhập bằng đúng email nhận lời mời (email ĐHĐN hoặc email Google cá nhân). Đăng nhập
            xong, bạn quay lại trang này để chấp nhận.
          </p>
        ) : null}

        {session.status === "authenticated" && session.consentRequired && (
          <p className="rounded-md bg-warning-subtle p-3.5 text-sm text-warning">
            Tài khoản này cần đồng ý cho xử lý dữ liệu cá nhân trước khi chấp nhận lời mời.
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

function KindBadge({ kind }: { readonly kind: InvitationKind }) {
  return (
    <span className="inline-flex w-fit items-center gap-1 rounded-sm bg-info-subtle px-2 py-0.5 text-sm font-medium text-info">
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
    <div className="flex flex-col gap-2 rounded-md border border-border p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="min-w-0 text-sm text-muted">
          Đang dùng tài khoản <strong className="font-semibold text-text">{fullName}</strong>
          <br />
          <span className="break-all text-text">{email}</span>
        </p>
        <Button
          variant="secondary"
          size="sm"
          loading={switchState === "busy"}
          onClick={onSwitchAccount}
        >
          {switchState === "busy" ? "Đang đăng xuất…" : "Dùng tài khoản khác"}
        </Button>
      </div>
      <p className="text-xs text-muted">
        Lời mời gửi tới email nào thì cần đăng nhập đúng tài khoản đó.
      </p>
      {switchState === "failed" && (
        <p role="alert" className="text-sm text-danger">
          Chưa đăng xuất được. Kiểm tra kết nối rồi thử lại.
        </p>
      )}
    </div>
  );
}
