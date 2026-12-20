"use client";
// Màn hình SC-41: Nhận lời mời (/invitations/[token]) dùng chung cho Giám khảo, Thành viên BTC
// (và dự phòng Cố vấn chuyên môn). Hiển thị bản xem trước an toàn trước khi đăng nhập (API-166);
// chỉ chấp nhận khi người dùng chủ động nhấn nút (API-81). Không ghi log hoặc lộ token.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button, ErrorAlert, Icon, LoadingSkeleton, StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import {
  acceptInvitation,
  fetchSession,
  isClientApiError,
  previewInvitation,
  type InvitationPreviewResponse,
} from "@/lib/judging/api-client";
import {
  describeInvitationKind,
  describeJudgingMutationError,
  formatJudgingDateTime,
  postAcceptDestination,
} from "@/lib/judging/view-models";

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

export function InvitationAcceptView({ token }: InvitationAcceptViewProps) {
  const [preview, setPreview] = useState<InvitationPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(true);
  const [previewError, setPreviewError] = useState<{
    readonly title: string;
    readonly message: string;
    readonly hint: string;
    readonly correlationId: string | null;
    readonly invalid: boolean;
  } | null>(null);

  const [session, setSession] = useState<SessionState>({ status: "loading" });
  const [accepting, setAccepting] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [acceptError, setAcceptError] = useState<{
    readonly title: string;
    readonly message: string;
    readonly hint: string;
    readonly correlationId: string | null;
    readonly requireLogin: boolean;
  } | null>(null);

  const inFlightRef = useRef(false);
  const returnToPath = `/invitations/${token}`;
  const loginLinkHref = { pathname: "/login", query: { returnTo: returnToPath } } as const;

  const loadData = useCallback(async () => {
    setPreviewLoading(true);
    setPreviewError(null);
    setSession({ status: "loading" });

    const [previewResult, sessionResult] = await Promise.allSettled([
      previewInvitation(token),
      fetchSession({ forceRefresh: true }),
    ]);

    if (previewResult.status === "fulfilled") {
      setPreview(previewResult.value);
    } else {
      const error: unknown = previewResult.reason;
      if (isClientApiError(error)) {
        const mapped = describeJudgingMutationError(error, "accept");
        setPreviewError({
          ...mapped,
          correlationId: error.correlationId,
          invalid: error.errorCode === "INVITATION_INVALID",
        });
      } else {
        setPreviewError({
          title: "Không tải được lời mời",
          message: "Không thể kết nối tới máy chủ để kiểm tra lời mời.",
          hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
          correlationId: null,
          invalid: false,
        });
      }
      setPreview(null);
    }

    if (sessionResult.status === "fulfilled") {
      setSession({
        status: "authenticated",
        fullName: sessionResult.value.user.fullName,
        email: sessionResult.value.user.email,
        consentRequired: sessionResult.value.consentRequired,
      });
    } else {
      setSession({ status: "guest" });
    }

    setPreviewLoading(false);
  }, [token]);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([previewInvitation(token), fetchSession({ forceRefresh: true })]).then(
      ([previewResult, sessionResult]) => {
        if (!active) return;
        if (previewResult.status === "fulfilled") {
          setPreview(previewResult.value);
        } else {
          const error: unknown = previewResult.reason;
          if (isClientApiError(error)) {
            const mapped = describeJudgingMutationError(error, "accept");
            setPreviewError({
              ...mapped,
              correlationId: error.correlationId,
              invalid: error.errorCode === "INVITATION_INVALID",
            });
          } else {
            setPreviewError({
              title: "Không tải được lời mời",
              message: "Không thể kết nối tới máy chủ để kiểm tra lời mời.",
              hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
              correlationId: null,
              invalid: false,
            });
          }
          setPreview(null);
        }

        if (sessionResult.status === "fulfilled") {
          setSession({
            status: "authenticated",
            fullName: sessionResult.value.user.fullName,
            email: sessionResult.value.user.email,
            consentRequired: sessionResult.value.consentRequired,
          });
        } else {
          setSession({ status: "guest" });
        }
        setPreviewLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [token]);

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
        const mapped = describeJudgingMutationError(error, "accept");
        setAcceptError({
          ...mapped,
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

  if (previewLoading) {
    return (
      <div className="mx-auto w-full max-w-xl py-4">
        <LoadingSkeleton variant="card" />
      </div>
    );
  }

  if (previewError !== null || preview === null) {
    return (
      <section className="mx-auto flex w-full max-w-xl flex-col gap-5 py-4">
        <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-warning-subtle text-warning-strong"
            >
              <Icon name="alert" className="size-5" />
            </span>
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl font-semibold text-text">
                {previewError?.title ?? "Lời mời không khả dụng"}
              </h1>
              <p className="text-base text-muted">
                {previewError?.message ??
                  "Liên kết lời mời không hợp lệ, đã hết hạn hoặc đã được sử dụng."}
              </p>
            </div>
          </div>

          <p className="rounded-md bg-surface-page p-3.5 text-sm text-text">
            {previewError?.hint ??
              "Vui lòng liên hệ Ban tổ chức để yêu cầu gửi lại đường dẫn lời mời mới."}
          </p>

          {previewError !== null && previewError.correlationId !== null && (
            <p className="text-sm text-muted">
              Mã tham chiếu:{" "}
              <code className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-text">
                {previewError.correlationId}
              </code>
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            {previewError !== null && !previewError.invalid && (
              <Button variant="primary" onClick={() => void loadData()}>
                Thử lại
              </Button>
            )}
            <Link href="/competitions" className={actionStyles("secondary")}>
              Khám phá cuộc thi
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const kindInfo = describeInvitationKind(preview.kind);
  const nextStep = postAcceptDestination(preview.kind);

  if (accepted) {
    return (
      <section className="mx-auto flex w-full max-w-xl flex-col gap-5 py-4">
        <div className="flex flex-col gap-4 rounded-lg border border-success bg-surface p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-success-subtle text-success"
            >
              <Icon name="check" className="size-5" />
            </span>
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl font-semibold text-text">Đã chấp nhận lời mời</h1>
              <p className="text-base text-muted">
                Bạn đã chính thức tham gia <strong>{preview.targetName}</strong> với vai trò{" "}
                <strong>{kindInfo.label}</strong>.
              </p>
            </div>
          </div>

          <p className="rounded-md bg-surface-page p-3.5 text-sm text-text">{nextStep.note}</p>

          <div className="flex flex-wrap items-center gap-3">
            <Link href={{ pathname: nextStep.href }} className={actionStyles("cta")}>
              {nextStep.label}
            </Link>
            <Link href="/" className={actionStyles("secondary")}>
              Về trang chủ
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto flex w-full max-w-xl flex-col gap-5 py-4">
      <div className="flex flex-col gap-5 rounded-lg border border-border bg-surface p-6 shadow-sm">
        <div className="flex flex-col gap-2">
          <StatusBadge status="PENDING" label={`Lời mời ${kindInfo.label}`} />
          <h1 className="text-2xl font-semibold text-text">{preview.targetName}</h1>
          <p className="text-base text-muted">{kindInfo.roleSummary}</p>
        </div>

        <dl className="grid gap-3 rounded-md border border-border bg-surface-page p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted">Vai trò được mời</dt>
            <dd className="font-semibold text-text">{kindInfo.label}</dd>
          </div>
          <div>
            <dt className="text-muted">Hiệu lực đến</dt>
            <dd className="font-semibold text-text">{formatJudgingDateTime(preview.expiresAt)}</dd>
          </div>
        </dl>

        {acceptError !== null && (
          <ErrorAlert
            title={acceptError.title}
            message={acceptError.message}
            hint={acceptError.hint}
            correlationId={acceptError.correlationId}
          />
        )}

        {session.status === "guest" ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">
              Đăng nhập bằng đúng tài khoản email nhận lời mời (email ĐHĐN hoặc email Google cá
              nhân). Sau khi đăng nhập, bạn sẽ quay lại trang này để xác nhận tham gia.
            </p>
            <Link href={loginLinkHref} className={actionStyles("cta")}>
              Đăng nhập để chấp nhận
            </Link>
          </div>
        ) : session.status === "authenticated" && session.consentRequired ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-warning">
              Tài khoản <strong>{session.fullName}</strong> cần xác nhận chấp thuận xử lý dữ liệu
              trước khi chấp nhận lời mời.
            </p>
            <Link href={loginLinkHref} className={actionStyles("cta")}>
              Hoàn tất chấp thuận và quay lại
            </Link>
          </div>
        ) : session.status === "authenticated" ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">
              Đang đăng nhập với tài khoản <strong>{session.fullName}</strong> ({session.email}).
              Hãy kiểm tra đúng tài khoản nhận lời mời trước khi nhấn chấp nhận.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="cta" loading={accepting} onClick={() => void handleAccept()}>
                {accepting ? "Đang xác nhận…" : "Chấp nhận lời mời"}
              </Button>
              {acceptError?.requireLogin && (
                <Link href={loginLinkHref} className={actionStyles("secondary")}>
                  Đăng nhập lại
                </Link>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
