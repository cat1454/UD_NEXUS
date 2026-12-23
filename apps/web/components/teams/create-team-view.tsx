"use client";
// Màn hình Tạo đội thi mới (/teams/new): chọn cuộc thi từ API-16, đặt tên đội (API-21),
// tự động mở hộp thoại SC-08 nếu tài khoản chưa có định danh trường (QT1, U02, U05).
import { TEAM_NAME_MAX_LENGTH } from "@ud-nexus/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";

import { CouncilSelectionNote } from "@/components/competitions/council-selection-note";
import {
  Button,
  EmptyState,
  ActionError,
  ErrorAlert,
  useFocusInvalid,
  Icon,
  LoadingSkeleton,
  StatusBadge,
  TextField,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import {
  applyIdentityOutcome,
  isVerificationRejectedError,
  REJECTED_IDENTITY_COPY,
} from "@/lib/teams/identity-state";
import {
  ClientApiError,
  createTeam,
  createTeamFromContact,
  isClientApiError,
  listOpenCompetitions,
  type CompetitionItem,
} from "@/lib/teams/api-client";
import {
  purgeForeignInviteLinks,
  rememberOneTimeInviteLink,
} from "@/lib/teams/invite-link-storage";
import type { StudentIdentityState } from "@/lib/teams/server-data";
import {
  describeVerificationBadge,
  formatVietnamDateTime,
  isCompetitionRegistrationClosed,
  resolveCompetitionSelection,
  validateTeamName,
} from "@/lib/teams/view-models";

import { StudentIdentityDialog, type StudentIdentityOutcome } from "./student-identity-dialog";

export interface CreateTeamViewProps {
  readonly initialIdentity: StudentIdentityState;
  /** Danh sách ID cuộc thi mà sinh viên đã thuộc một đội (để cảnh báo sớm tránh lỗi ALREADY_IN_TEAM). */
  readonly existingTeamCompetitionIds: readonly string[];
  /** Cuộc thi được chọn sẵn khi mở từ trang chi tiết cuộc thi (?competitionId=...). */
  readonly initialCompetitionId?: string;
  /** Kênh Bảng tin đã định danh (?connectionId=...): lập đội cùng liên hệ đó qua API-68. */
  readonly connectionId?: string;
  /** Mốc giờ máy chủ (ISO UTC) để lọc cuộc thi đã hết hạn đăng ký đồng bộ giờ máy chủ. */
  readonly serverNowIso?: string;
  /** Dữ liệu cuộc thi có thể truyền sẵn khi kiểm thử SSR. */
  readonly initialCompetitions?: readonly CompetitionItem[];
}

export function CreateTeamView({
  initialIdentity,
  existingTeamCompetitionIds,
  initialCompetitionId = "",
  connectionId,
  serverNowIso,
  initialCompetitions,
}: CreateTeamViewProps) {
  const router = useRouter();
  const [identity, setIdentity] = useState<StudentIdentityState>(initialIdentity);
  const initialFilteredCompetitions =
    initialCompetitions === undefined
      ? []
      : serverNowIso !== undefined && Number.isFinite(Date.parse(serverNowIso))
        ? initialCompetitions.filter(
            (item) =>
              !isCompetitionRegistrationClosed(item.registrationDeadline, Date.parse(serverNowIso)),
          )
        : initialCompetitions;
  const initialResolution =
    initialCompetitions !== undefined
      ? resolveCompetitionSelection({
          items: initialFilteredCompetitions,
          initialCompetitionId,
          currentSelectedId: initialCompetitionId,
          existingTeamCompetitionIds,
        })
      : { selectedCompetitionId: initialCompetitionId, requestedUnavailable: false };

  const [competitions, setCompetitions] = useState<readonly CompetitionItem[]>(
    initialFilteredCompetitions,
  );
  const [loadingCompetitions, setLoadingCompetitions] = useState(initialCompetitions === undefined);
  const [competitionsError, setCompetitionsError] = useState<ClientApiError | null>(null);

  const [selectedCompetitionId, setSelectedCompetitionId] = useState(
    initialResolution.selectedCompetitionId,
  );
  const [requestedCompetitionUnavailable, setRequestedCompetitionUnavailable] = useState(
    initialResolution.requestedUnavailable,
  );
  const [teamName, setTeamName] = useState("");
  const [competitionFieldError, setCompetitionFieldError] = useState<string | null>(null);
  const [nameFieldError, setNameFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<ClientApiError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [identityDialogOpen, setIdentityDialogOpen] = useState(false);
  const [identityNotice, setIdentityNotice] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const selectId = useId();
  const selectErrorId = `${selectId}-error`;
  const existingCompetitionSet = new Set(existingTeamCompetitionIds);

  const applyLoadedCompetitions = useCallback(
    (items: readonly CompetitionItem[]) => {
      setCompetitions(items);
      setSelectedCompetitionId((current) => {
        const resolved = resolveCompetitionSelection({
          items,
          initialCompetitionId,
          currentSelectedId: current,
          existingTeamCompetitionIds,
        });
        setRequestedCompetitionUnavailable(resolved.requestedUnavailable);
        return resolved.selectedCompetitionId;
      });
    },
    [existingTeamCompetitionIds, initialCompetitionId],
  );

  const fetchCompetitions = useCallback(async () => {
    setLoadingCompetitions(true);
    setCompetitionsError(null);
    try {
      const result = await listOpenCompetitions({ referenceNowIso: serverNowIso });
      applyLoadedCompetitions(result.data);
    } catch (error) {
      setCompetitionsError(
        isClientApiError(error)
          ? error
          : new ClientApiError({
              statusCode: 0,
              errorCode: "NETWORK_ERROR",
              message: "Không tải được danh sách cuộc thi đang mở.",
              hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
            }),
      );
    } finally {
      setLoadingCompetitions(false);
    }
  }, [applyLoadedCompetitions, serverNowIso]);

  useEffect(() => {
    purgeForeignInviteLinks(identity.userId);
  }, [identity.userId]);

  useEffect(() => {
    if (initialCompetitions !== undefined) return undefined;
    const controller = new AbortController();
    void listOpenCompetitions({ signal: controller.signal, referenceNowIso: serverNowIso })
      .then((result) => {
        if (controller.signal.aborted) return;
        applyLoadedCompetitions(result.data);
        setCompetitionsError(null);
        setLoadingCompetitions(false);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setCompetitionsError(
          isClientApiError(error)
            ? error
            : new ClientApiError({
                statusCode: 0,
                errorCode: "NETWORK_ERROR",
                message: "Không tải được danh sách cuộc thi đang mở.",
                hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
              }),
        );
        setLoadingCompetitions(false);
      });
    return () => controller.abort();
  }, [applyLoadedCompetitions, initialCompetitions, serverNowIso]);

  const selectedCompetition =
    competitions.find((item) => item.id === selectedCompetitionId) ?? null;
  const alreadyInSelectedCompetition =
    selectedCompetition !== null && existingCompetitionSet.has(selectedCompetition.id);
  const verificationBadge = describeVerificationBadge(identity.verificationStatus);

  const { formRef, focusInvalid } = useFocusInvalid();

  async function executeCreateTeam() {
    if (inFlightRef.current || submitting) return;
    setCompetitionFieldError(null);
    setNameFieldError(null);
    setSubmitError(null);

    let hasInvalid = false;
    if (selectedCompetitionId === "") {
      setCompetitionFieldError("Chọn cuộc thi bạn muốn lập đội.");
      hasInvalid = true;
    }
    const nameError = validateTeamName(teamName);
    if (nameError !== null) {
      setNameFieldError(nameError);
      hasInvalid = true;
    }
    if (hasInvalid) {
      focusInvalid();
      return;
    }

    if (!identity.hasValidIdentity) {
      setIdentityDialogOpen(true);
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);
    try {
      const input = { competitionId: selectedCompetitionId, name: teamName.trim() };
      const created =
        connectionId === undefined
          ? await createTeam(input)
          : await createTeamFromContact({ ...input, connectionId });
      rememberOneTimeInviteLink({
        teamId: created.teamId,
        userId: identity.userId,
        inviteCode: created.inviteCode,
        inviteLink: created.inviteLink,
        expiresAt: created.inviteExpiresAt,
      });
      router.refresh();
      router.push(`/teams/${created.teamId}?created=1`);
    } catch (error) {
      if (isClientApiError(error)) {
        if (isVerificationRejectedError(error)) {
          setIdentity((prev) => ({ ...prev, hasValidIdentity: false, verificationRejected: true }));
          setSubmitError(error);
          return;
        }
        if (error.errorCode === "STUDENT_IDENTITY_REQUIRED") {
          setIdentity((prev) => ({ ...prev, hasValidIdentity: false }));
          setIdentityDialogOpen(true);
          return;
        }
        // API-68 còn trả CONFLICT khi tài khoản của liên hệ chưa đủ điều kiện; khi đó chỉ hiện thông báo chung.
        if (error.errorCode === "CONFLICT" && connectionId === undefined) {
          setNameFieldError("Chọn tên đội khác chưa được sử dụng.");
        }
        if (error.errorCode === "VALIDATION_ERROR") {
          for (const issue of error.fieldErrors) {
            if (issue.field === "name") setNameFieldError(issue.message);
            if (issue.field === "competitionId") setCompetitionFieldError(issue.message);
          }
        }
        setSubmitError(error);
        focusInvalid();
      } else {
        setSubmitError(
          new ClientApiError({
            statusCode: 0,
            errorCode: "NETWORK_ERROR",
            message: "Không thể tạo đội thi.",
            hint: "Kiểm tra kết nối mạng rồi thử lại.",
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
    void executeCreateTeam();
  }

  function handleIdentityCompleted(outcome: StudentIdentityOutcome) {
    setIdentity((prev) => applyIdentityOutcome(prev, outcome));
    setIdentityNotice(
      outcome.verificationStatus === "DOMAIN_VERIFIED"
        ? "Đã xác thực email trường thành công. Bạn có thể bấm Tạo đội thi ngay."
        : identity.verificationRejected
          ? REJECTED_IDENTITY_COPY.saved
          : "Đã lưu Trường thành viên và MSSV. Bạn có thể bấm Tạo đội thi ngay.",
    );
    router.refresh();
  }

  // Ô còn trống được báo sau khi bấm Tạo đội thi (executeCreateTeam), không hiện lỗi khi trang vừa mở.
  const submitDisabledReason = loadingCompetitions
    ? "Đang tải danh sách cuộc thi."
    : alreadyInSelectedCompetition
      ? "Bạn đã có đội ở cuộc thi này."
      : undefined;

  // Tóm tắt điều kiện dùng chung cho cột phải (desktop) và khối thu gọn ngay dưới ô chọn (điện thoại).
  const rulesSummary = (
    <>
      {selectedCompetition === null ? (
        <p className="mt-2 text-sm text-muted">
          Chọn một cuộc thi để xem quy mô đội, điều kiện dự thi và hạn đăng ký.
        </p>
      ) : (
        <dl className="mt-4 flex flex-col gap-3 text-sm">
          <div className="flex flex-col gap-0.5 border-b border-border pb-3">
            <dt className="text-muted">Cuộc thi</dt>
            <dd className="font-semibold text-text">{selectedCompetition.title}</dd>
          </div>
          <div className="flex flex-col gap-0.5 border-b border-border pb-3">
            <dt className="text-muted">Đơn vị tổ chức</dt>
            <dd className="font-medium text-text">
              {selectedCompetition.organizerUnit.name} (
              {selectedCompetition.organizerUnit.university.code})
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
            <dt className="text-muted">Quy mô đội</dt>
            <dd className="font-semibold text-text tabular-nums">
              {selectedCompetition.interSchoolRequirement.minTeamSize}–
              {selectedCompetition.interSchoolRequirement.maxTeamSize} sinh viên
            </dd>
          </div>
          {selectedCompetition.interSchoolRequirement.minUniversities > 1 && (
            <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
              <dt className="text-muted">Yêu cầu liên trường</dt>
              <dd className="font-semibold text-text tabular-nums">
                Tối thiểu {selectedCompetition.interSchoolRequirement.minUniversities} trường
              </dd>
            </div>
          )}
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted">Hạn đăng ký (GMT+7)</dt>
            <dd className="font-semibold text-text tabular-nums">
              {formatVietnamDateTime(selectedCompetition.registrationDeadline)}
            </dd>
          </div>
          {selectedCompetition.councilRequired && (
            <div className="flex flex-col gap-1 border-t border-border pt-3">
              <dt className="font-medium text-text">Cách xét chọn</dt>
              <dd>
                <CouncilSelectionNote />
              </dd>
            </div>
          )}
        </dl>
      )}
    </>
  );

  return (
    <div className="flex flex-col gap-6">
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
        <h1 className="text-2xl sm:text-3xl text-text">Tạo đội thi mới</h1>
        {connectionId !== undefined && (
          <p className="max-w-2xl text-text">
            Đội gồm bạn và liên hệ đã xem danh tính trên Bảng tin. Bạn ấy vào đội ngay khi tạo xong
            và nhận được thông báo.
          </p>
        )}
        <p className="max-w-2xl text-muted">
          Bạn sẽ trở thành Trưởng nhóm và nhận ngay mã mời{" "}
          <span className="font-mono font-medium text-text">XXX-XXX</span> cùng đường dẫn mời để mời
          thêm thành viên vào đội.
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
                  : "Hoàn thiện thông tin trường thành viên trước khi tạo đội"}
              </h2>
              <p className="text-sm text-text">
                {identity.verificationRejected
                  ? REJECTED_IDENTITY_COPY.description
                  : "Hệ thống cần biết trường thành viên Đại học Đà Nẵng của bạn để xác minh hồ sơ sinh viên và kiểm tra điều kiện dự thi. Chỉ cần khai báo một lần duy nhất."}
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

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section
          aria-labelledby="create-team-form-heading"
          className="rounded-lg border border-border bg-surface p-6 shadow-sm"
        >
          <h2 id="create-team-form-heading" className="mb-5 text-xl text-text">
            Thông tin đội thi
          </h2>

          {loadingCompetitions ? (
            <LoadingSkeleton
              variant="lines"
              count={4}
              label="Đang tải danh sách cuộc thi đang mở"
            />
          ) : competitionsError !== null ? (
            <ErrorAlert
              title="Không tải được danh sách cuộc thi"
              message={competitionsError.message}
              hint={competitionsError.hint}
              correlationId={competitionsError.correlationId}
              onRetry={() => void fetchCompetitions()}
            />
          ) : competitions.length === 0 ? (
            <EmptyState
              title="Chưa có cuộc thi nào đang mở đăng ký"
              description={
                requestedCompetitionUnavailable
                  ? "Cuộc thi từ đường dẫn bạn mở hiện đã hết hạn đăng ký hoặc không khả dụng, và hiện chưa có cuộc thi nào khác đang mở."
                  : "Khi Ban tổ chức công bố cuộc thi mới và mở vòng đăng ký, bạn có thể tạo đội tại đây."
              }
              action={
                <Link href={{ pathname: "/competitions" }} className={actionStyles("secondary")}>
                  Xem cổng cuộc thi
                </Link>
              }
            />
          ) : (
            <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
              {requestedCompetitionUnavailable && (
                <div
                  role="alert"
                  data-testid="requested-competition-unavailable"
                  className="flex items-start gap-2.5 rounded-md border border-warning-strong/40 bg-warning-subtle p-3.5 text-sm text-warning"
                >
                  <Icon name="alert" className="mt-0.5 shrink-0" />
                  <span>
                    Cuộc thi được chọn từ đường dẫn hiện đã hết hạn đăng ký hoặc không còn khả dụng.
                    Vui lòng chọn lại một cuộc thi đang mở bên dưới để tiếp tục.
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label htmlFor={selectId} className="font-medium text-text">
                  Cuộc thi tham gia
                  <span aria-hidden="true" className="text-danger">
                    {" *"}
                  </span>
                </label>
                <p className="text-sm text-muted">
                  Chỉ hiển thị các cuộc thi đã công bố và còn hạn đăng ký. Mỗi cuộc thi bạn chỉ
                  thuộc một đội.
                </p>
                <select
                  id={selectId}
                  required
                  value={selectedCompetitionId}
                  disabled={submitting}
                  aria-invalid={competitionFieldError !== null || undefined}
                  aria-describedby={competitionFieldError !== null ? selectErrorId : undefined}
                  onChange={(event) => {
                    setSelectedCompetitionId(event.target.value);
                    setRequestedCompetitionUnavailable(false);
                    setCompetitionFieldError(null);
                    setSubmitError(null);
                  }}
                  className={
                    competitionFieldError !== null
                      ? "min-h-touch w-full rounded-md border-2 border-danger bg-surface px-3 text-base text-text"
                      : "min-h-touch w-full rounded-md border border-border-control bg-surface px-3 text-base text-text hover:border-primary focus:border-primary"
                  }
                >
                  <option value="">Chọn cuộc thi…</option>
                  {competitions.map((comp) => {
                    const joined = existingCompetitionSet.has(comp.id);
                    return (
                      <option key={comp.id} value={comp.id}>
                        {comp.title}
                        {joined ? " (Bạn đã có đội)" : ""}
                      </option>
                    );
                  })}
                </select>
                {competitionFieldError !== null && (
                  <p
                    id={selectErrorId}
                    aria-live="polite"
                    className="flex items-start gap-1 text-sm text-danger"
                  >
                    <Icon name="alert" className="mt-1" />
                    <span>{competitionFieldError}</span>
                  </p>
                )}
                <details className="rounded-md border border-border bg-surface-page px-3 lg:hidden">
                  <summary className="flex min-h-touch cursor-pointer items-center text-sm font-semibold text-text">
                    Điều kiện đội thi
                  </summary>
                  <div className="pb-3">{rulesSummary}</div>
                </details>
              </div>

              {alreadyInSelectedCompetition && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-md border border-warning-strong/40 bg-warning-subtle p-3.5 text-sm text-warning"
                >
                  <Icon name="alert" className="mt-0.5" />
                  <span>
                    Bạn đã thuộc một đội trong cuộc thi này. Chọn cuộc thi khác hoặc quay lại{" "}
                    <Link
                      href={{ pathname: "/teams" }}
                      className="inline-flex min-h-target items-center font-semibold text-primary underline underline-offset-4"
                    >
                      Đội của tôi
                    </Link>
                    .
                  </span>
                </div>
              )}

              <TextField
                label="Tên đội thi"
                required
                maxLength={TEAM_NAME_MAX_LENGTH}
                placeholder="Ví dụ: Đội Xanh Lá Đại học Đà Nẵng"
                hint="Tên đội phải là duy nhất trong cuộc thi (không phân biệt chữ hoa, chữ thường)."
                value={teamName}
                error={nameFieldError}
                disabled={submitting}
                onChange={(event) => {
                  setTeamName(event.target.value);
                  setNameFieldError(null);
                  setSubmitError(null);
                }}
              />

              {submitError !== null && (
                <div className="flex flex-col gap-2 empty:hidden">
                  <ActionError
                    error={submitError}
                    onRetry={
                      submitError.errorCode === "NETWORK_ERROR" ||
                      submitError.errorCode === "SERVICE_NOT_READY"
                        ? () => void executeCreateTeam()
                        : undefined
                    }
                    retrying={submitting}
                  />
                  {submitError.errorCode === "UNAUTHENTICATED" && (
                    <Link
                      href={{ pathname: "/login", query: { returnTo: "/teams/new" } }}
                      className="inline-flex min-h-touch w-fit items-center font-medium text-primary underline underline-offset-4"
                    >
                      Đăng nhập lại để tiếp tục
                    </Link>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
                <Button
                  type="submit"
                  variant="cta"
                  loading={submitting}
                  disabledReason={submitDisabledReason}
                >
                  {identity.hasValidIdentity ? "Tạo đội thi" : "Xác minh và tạo đội"}
                </Button>
                <Link href={{ pathname: "/teams" }} className={actionStyles("secondary")}>
                  Hủy
                </Link>
              </div>
            </form>
          )}
        </section>

        {/* Cột phải: Tóm tắt quy định cuộc thi đang chọn */}
        <aside className="hidden flex-col gap-4 lg:flex">
          <section
            aria-labelledby="competition-rules-heading"
            className="sticky top-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
          >
            <h2 id="competition-rules-heading" className="text-lg text-text">
              Điều kiện đội thi
            </h2>
            {rulesSummary}
          </section>
        </aside>
      </div>

      <StudentIdentityDialog
        open={identityDialogOpen}
        onClose={() => setIdentityDialogOpen(false)}
        contextReason="Cần xác minh trường thành viên Đại học Đà Nẵng trước khi tạo đội thi mới. Thông tin tên đội bạn đã nhập vẫn được giữ nguyên."
        initialHasStudentCodeConsent={identity.hasStudentCodeConsent}
        onCompleted={handleIdentityCompleted}
      />
    </div>
  );
}
