"use client";
// Màn hình Gia nhập đội (/teams/join): hỗ trợ cả đường dẫn mời (?token=..., API-25)
// lẫn nhập mã mời 6 ký tự (API-24), kèm kiểm tra định danh sinh viên SC-08 (U02, U06).
import Link from "next/link";
import { APPEAL_PATH } from "@/lib/appeal";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button, ErrorAlert, Icon, StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import {
  applyIdentityOutcome,
  isVerificationRejectedError,
  REJECTED_IDENTITY_COPY,
} from "@/lib/teams/identity-state";
import { ClientApiError, isClientApiError, joinTeamByLink } from "@/lib/teams/api-client";
import {
  clearAllOneTimeInviteLinks,
  purgeForeignInviteLinks,
} from "@/lib/teams/invite-link-storage";
import type { StudentIdentityState } from "@/lib/teams/server-data";
import { describeVerificationBadge } from "@/lib/teams/view-models";

import { InviteCodeJoinForm } from "./invite-code-join-form";
import { StudentIdentityDialog, type StudentIdentityOutcome } from "./student-identity-dialog";

export interface JoinTeamViewProps {
  /** Trạng thái phiên của người xem (null = khách chưa đăng nhập). */
  readonly viewerRole: "GUEST" | "STUDENT" | "NON_STUDENT" | "SUSPENDED";
  readonly initialIdentity: StudentIdentityState | null;
  /** Raw token trích từ query `?token=...` (không ghi log, chỉ gửi qua body API-25 khi người dùng bấm xác nhận). */
  readonly inviteToken: string | null;
}

export function JoinTeamView({ viewerRole, initialIdentity, inviteToken }: JoinTeamViewProps) {
  const router = useRouter();
  const [identity, setIdentity] = useState<StudentIdentityState | null>(initialIdentity);
  const [joiningLink, setJoiningLink] = useState(false);
  const [linkError, setLinkError] = useState<ClientApiError | null>(null);
  const [showManualCodeInstead, setShowManualCodeInstead] = useState(false);

  const [identityDialogOpen, setIdentityDialogOpen] = useState(false);
  const [identityNotice, setIdentityNotice] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  // Khi khách/tài khoản bị khóa hoặc đổi tài khoản mở /teams/join, dọn ngay đường dẫn lưu tạm cũ.
  useEffect(() => {
    if (viewerRole === "GUEST" || viewerRole === "SUSPENDED" || identity === null) {
      clearAllOneTimeInviteLinks();
      return;
    }
    purgeForeignInviteLinks(identity.userId);
  }, [viewerRole, identity]);

  const hasToken = inviteToken !== null && inviteToken.trim() !== "";
  const returnToPath = hasToken
    ? `/teams/join?token=${encodeURIComponent(inviteToken)}`
    : "/teams/join";

  async function handleJoinByLink() {
    if (!hasToken || inFlightRef.current || joiningLink) return;
    setLinkError(null);

    if (identity !== null && !identity.hasValidIdentity) {
      setIdentityDialogOpen(true);
      return;
    }

    inFlightRef.current = true;
    setJoiningLink(true);
    try {
      const joined = await joinTeamByLink(inviteToken.trim());
      router.refresh();
      router.push(`/teams/${joined.teamId}?joined=1`);
    } catch (error) {
      if (isClientApiError(error)) {
        if (isVerificationRejectedError(error)) {
          setIdentity((prev) =>
            prev === null ? null : { ...prev, hasValidIdentity: false, verificationRejected: true },
          );
          setLinkError(error);
          return;
        }
        if (error.errorCode === "STUDENT_IDENTITY_REQUIRED") {
          setIdentity((prev) => (prev === null ? null : { ...prev, hasValidIdentity: false }));
          setIdentityDialogOpen(true);
          return;
        }
        setLinkError(error);
      } else {
        setLinkError(
          new ClientApiError({
            statusCode: 0,
            errorCode: "NETWORK_ERROR",
            message: "Không thể kết nối để xác nhận đường dẫn mời.",
            hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
          }),
        );
      }
    } finally {
      inFlightRef.current = false;
      setJoiningLink(false);
    }
  }

  function handleIdentityCompleted(outcome: StudentIdentityOutcome) {
    setIdentity((prev) => (prev === null ? null : applyIdentityOutcome(prev, outcome)));
    setIdentityNotice(
      outcome.verificationStatus === "DOMAIN_VERIFIED"
        ? "Đã xác thực email trường thành công. Bạn có thể bấm Gia nhập đội ngay."
        : identity?.verificationRejected
          ? REJECTED_IDENTITY_COPY.saved
          : "Đã lưu Trường thành viên và MSSV. Bạn có thể bấm Gia nhập đội ngay.",
    );
    router.refresh();
  }

  // Trường hợp 1: Khách chưa đăng nhập (mở từ đường dẫn mời bạn bè gửi)
  if (viewerRole === "GUEST") {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-6">
        <section className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6 shadow-sm sm:p-8">
          <div className="inline-flex size-11 items-center justify-center rounded-full bg-primary-subtle text-primary">
            <Icon name="lock" className="size-5" />
          </div>
          <h1 className="text-2xl text-text">
            {hasToken ? "Đăng nhập để nhận lời mời vào đội" : "Đăng nhập để gia nhập đội thi"}
          </h1>
          <p className="text-muted">
            {hasToken
              ? "Bạn vừa mở một đường dẫn mời tham gia đội thi trên UD_NEXUS. Hãy đăng nhập bằng tài khoản sinh viên để tiếp tục xác nhận gia nhập."
              : "Chỉ tài khoản sinh viên đã đăng nhập mới có thể gia nhập đội thi."}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href={{ pathname: "/login", query: { returnTo: returnToPath } }}
              className={actionStyles("cta")}
            >
              Đăng nhập tài khoản sinh viên
            </Link>
            <Link href={{ pathname: "/" }} className={actionStyles("secondary")}>
              Về trang chủ
            </Link>
          </div>
        </section>
      </div>
    );
  }

  // Trường hợp 2: Tài khoản bị khóa
  if (viewerRole === "SUSPENDED") {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-6">
        <ErrorAlert
          title="Tài khoản đang bị tạm khóa"
          message="Bạn không thể gia nhập đội thi khi tài khoản đang ở trạng thái tạm khóa."
          hint="Kiểm tra thông báo chế tài hoặc gửi khiếu nại nếu cho rằng quyết định chưa chính xác."
        />
        <Link
          href={{ pathname: APPEAL_PATH }}
          prefetch={false}
          className={actionStyles("secondary")}
        >
          Xem chế tài và gửi khiếu nại
        </Link>
      </div>
    );
  }

  // Trường hợp 3: Không phải sinh viên (STAFF / ADMIN)
  if (viewerRole === "NON_STUDENT" || identity === null) {
    return (
      // Không phải lỗi của người dùng: giải thích nhẹ nhàng thay vì hộp cảnh báo đỏ.
      <section
        aria-labelledby="join-non-student-heading"
        className="mx-auto flex max-w-xl flex-col gap-4 rounded-lg border border-border bg-surface p-6 shadow-sm"
      >
        <span
          aria-hidden="true"
          className="inline-flex size-10 items-center justify-center rounded-full bg-info-subtle text-info"
        >
          <Icon name="info" />
        </span>
        <h1 id="join-non-student-heading" className="text-2xl text-text">
          Trang này dành cho sinh viên
        </h1>
        <p className="text-muted">
          Gia nhập đội thi chỉ áp dụng cho tài khoản sinh viên Đại học Đà Nẵng. Tài khoản của bạn
          vẫn xem được thông tin cuộc thi và hồ sơ của mình.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href={{ pathname: "/competitions" }} className={actionStyles("primary")}>
            Xem cuộc thi
          </Link>
          <Link href={{ pathname: "/me" }} className={actionStyles("secondary")}>
            Về hồ sơ
          </Link>
        </div>
      </section>
    );
  }

  const verificationBadge = describeVerificationBadge(identity.verificationStatus);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <nav aria-label="Đường dẫn quay lại">
        <Link
          href={{ pathname: "/teams" }}
          className="inline-flex min-h-touch items-center gap-1.5 text-sm font-medium text-primary hover:text-primary-hover hover:underline underline-offset-4"
        >
          <span aria-hidden="true">←</span>
          <span>Quay lại Đội của tôi</span>
        </Link>
      </nav>

      <header className="flex flex-col gap-2 rounded-xl bg-hero px-5 py-6 sm:px-8">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={verificationBadge.statusKey} label={verificationBadge.label} />
          {identity.university !== null && (
            <span className="rounded-sm bg-surface px-2.5 py-0.5 text-sm font-medium text-muted">
              {identity.university.code}
            </span>
          )}
        </div>
        <h1 className="text-2xl sm:text-3xl text-text">
          {hasToken && !showManualCodeInstead
            ? "Xác nhận gia nhập đội qua đường dẫn mời"
            : "Gia nhập đội bằng mã mời"}
        </h1>
        <p className="text-muted">
          {hasToken && !showManualCodeInstead
            ? "Bấm nút bên dưới để hoàn tất gia nhập đội. Hệ thống sẽ tự cập nhật sĩ số và điều kiện dự thi của đội ngay lập tức."
            : "Nhập mã mời 6 ký tự dạng XXX-XXX do Trưởng nhóm cung cấp."}
        </p>
      </header>

      {identityNotice !== null && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-2.5 rounded-lg border border-success/30 bg-success-subtle px-4 py-3 text-sm text-success"
        >
          <Icon name="check" className="mt-0.5" />
          <span>{identityNotice}</span>
        </div>
      )}

      {!identity.hasValidIdentity && (
        <section
          aria-label="Yêu cầu xác minh sinh viên"
          className="flex flex-col gap-3 rounded-lg border border-warning-strong/40 bg-warning-subtle p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <Icon name="alert" className="mt-0.5 text-warning-strong" />
            <div className="flex flex-col gap-1">
              <h2 className="text-base text-warning">
                {identity.verificationRejected
                  ? REJECTED_IDENTITY_COPY.title
                  : "Cần khai báo trường thành viên trước khi gia nhập đội"}
              </h2>
              <p className="text-sm text-text">
                {identity.verificationRejected
                  ? REJECTED_IDENTITY_COPY.description
                  : "Hoàn thiện thông tin sinh viên một lần để hệ thống xác nhận trường của bạn khi tham gia đội thi."}
              </p>
            </div>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIdentityDialogOpen(true)}
            className="shrink-0"
          >
            Xác minh sinh viên
          </Button>
        </section>
      )}

      {hasToken && !showManualCodeInstead ? (
        <section className="flex flex-col gap-5 rounded-lg border border-border bg-surface p-6 shadow-sm">
          <div className="flex flex-col gap-1.5">
            <h2 className="text-lg text-text">Bạn đã sẵn sàng tham gia?</h2>
            <p className="text-sm text-muted">
              Mỗi sinh viên chỉ tham gia tối đa một đội trong cùng một cuộc thi. Đường dẫn mời sẽ
              hết hiệu lực nếu quá hạn hoặc Trưởng nhóm đã tạo lại mã mới.
            </p>
          </div>

          {linkError !== null && (
            <div className="flex flex-col gap-2">
              <ErrorAlert
                message={linkError.message}
                hint={linkError.hint}
                correlationId={linkError.correlationId}
                onRetry={
                  linkError.errorCode === "NETWORK_ERROR" ||
                  linkError.errorCode === "SERVICE_NOT_READY"
                    ? () => void handleJoinByLink()
                    : undefined
                }
                retrying={joiningLink}
              />
              {linkError.errorCode === "UNAUTHENTICATED" && (
                <Link
                  href={{ pathname: "/login", query: { returnTo: returnToPath } }}
                  className="inline-flex min-h-touch w-fit items-center font-medium text-primary underline underline-offset-4"
                >
                  Đăng nhập lại để tiếp tục
                </Link>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
            <Button variant="cta" loading={joiningLink} onClick={() => void handleJoinByLink()}>
              {identity.hasValidIdentity ? "Gia nhập đội ngay" : "Xác minh và gia nhập đội"}
            </Button>
            <Button
              variant="secondary"
              disabledReason={joiningLink ? "Đang xử lý" : undefined}
              onClick={() => setShowManualCodeInstead(true)}
            >
              Nhập mã mời XXX-XXX thay thế
            </Button>
          </div>
        </section>
      ) : (
        <section className="flex flex-col gap-5 rounded-lg border border-border bg-surface p-6 shadow-sm">
          <InviteCodeJoinForm
            submitVariant="cta"
            onIdentityRequired={() => setIdentityDialogOpen(true)}
            onJoined={(result) => {
              router.refresh();
              router.push(`/teams/${result.teamId}?joined=1`);
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm text-muted">
            <span>Chưa có mã mời?</span>
            <Link
              href={{ pathname: "/teams/new" }}
              className="inline-flex min-h-touch items-center font-medium text-primary underline-offset-4 hover:text-primary-hover hover:underline"
            >
              Tạo đội thi mới
            </Link>
          </div>
        </section>
      )}

      <StudentIdentityDialog
        open={identityDialogOpen}
        onClose={() => setIdentityDialogOpen(false)}
        contextReason="Hoàn thiện thông tin trường thành viên Đại học Đà Nẵng trước khi gia nhập đội thi."
        initialHasStudentCodeConsent={identity.hasStudentCodeConsent}
        onCompleted={handleIdentityCompleted}
      />
    </div>
  );
}
