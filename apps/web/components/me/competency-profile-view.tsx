"use client";
// Màn hình Hồ sơ năng lực sinh viên SC-06 (/me, U03, QT11, T-050).
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { actionStyles } from "@/components/ui/action-styles";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ActionError } from "@/components/ui/action-error";
import { ErrorAlert } from "@/components/ui/error-alert";
import { ExpandableList } from "@/components/ui/expandable-list";
import { Icon, type IconName } from "@/components/ui/icons";
import { LoadingSkeleton } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { TextField } from "@/components/ui/text-field";
import {
  deletePblProject,
  fetchMyProfile,
  ProfileApiError,
  updateMyProfile,
  updateTakeawayCardVisibility,
  type MyProfile,
  type PblProjectItem,
} from "@/lib/me/profile-api-client";
import { StudentIdentityDialog } from "@/components/teams/student-identity-dialog";
import { schoolVisual } from "@/lib/schools";

import { PblProjectDialog } from "./pbl-project-dialog";
import { ThinkingAxesChart } from "./thinking-axes-chart";

const EDITORIAL_CANVAS =
  "flex min-w-0 flex-col gap-6 xl:-mt-8 xl:-mb-8 xl:min-h-[calc(100dvh-4rem)] xl:bg-surface xl:pt-8 xl:pb-8 xl:shadow-[0_0_0_100vmax_var(--color-surface)] xl:[clip-path:inset(0_-100vmax)]";

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "SV";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function formatDateVi(iso: string | null): string | null {
  if (iso === null) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function verificationBadgeProps(status: MyProfile["verificationStatus"]) {
  if (status === "DOMAIN_VERIFIED") {
    return { status: "APPROVED", label: "Đã xác thực email trường" } as const;
  }
  if (status === "MANUALLY_VERIFIED") {
    return { status: "APPROVED", label: "Đã xác thực thủ công" } as const;
  }
  return { status: "PENDING", label: "Chưa xác thực email trường" } as const;
}

function ToggleSwitch({
  checked,
  loading = false,
  disabled = false,
  ariaLabel,
  onToggle,
}: {
  readonly checked: boolean;
  readonly loading?: boolean;
  readonly disabled?: boolean;
  readonly ariaLabel: string;
  readonly onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-busy={loading || undefined}
      disabled={disabled}
      onClick={onToggle}
      className="inline-flex min-h-touch min-w-touch shrink-0 items-center justify-center rounded-full focus:outline-2 focus:outline-offset-2 focus:outline-focus disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span
        aria-hidden="true"
        className={`ui-switch-track relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-(--duration-fast) ${
          checked ? "border-primary bg-primary" : "border-border-control bg-surface-sunken"
        }`}
      >
        <span
          className={`ui-switch-knob inline-block size-4 rounded-full bg-white shadow-sm transition-transform duration-(--duration-fast) ${
            checked ? "translate-x-6" : "translate-x-0.5"
          }`}
        />
      </span>
    </button>
  );
}

function FlatEmptyState({
  icon,
  title,
  description,
  action,
}: {
  readonly icon: IconName;
  readonly title: string;
  readonly description: string;
  readonly action?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 py-1">
      <span
        aria-hidden="true"
        className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-muted"
      >
        <Icon name={icon} className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-sm font-medium text-text">{title}</p>
        <p className="text-sm text-muted">{description}</p>
        {action && <div className="pt-0.5">{action}</div>}
      </div>
    </div>
  );
}

export function CompetencyProfileView() {
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ProfileApiError | null>(null);
  const [actionError, setActionError] = useState<ProfileApiError | null>(null);

  // Chỉnh sửa nhanh tên hiển thị + bio (API-07)
  const [editingProfile, setEditingProfile] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftBio, setDraftBio] = useState("");
  const [nameError, setNameError] = useState<string | undefined>();
  const [savingProfile, setSavingProfile] = useState(false);
  const [togglingReady, setTogglingReady] = useState(false);
  const [togglingAxis, setTogglingAxis] = useState(false);
  const [togglingCardId, setTogglingCardId] = useState<string | null>(null);

  // Hộp thoại PBL (API-09, API-10)
  const [pblDialogOpen, setPblDialogOpen] = useState(false);
  const [editingPbl, setEditingPbl] = useState<PblProjectItem | null>(null);
  const [deletingPbl, setDeletingPbl] = useState<PblProjectItem | null>(null);
  const [deletingInProgress, setDeletingInProgress] = useState(false);

  const [verifyingEmail, setVerifyingEmail] = useState(false);

  const router = useRouter();
  const addPblButtonId = useId();
  const pblOpenerRef = useRef<HTMLElement | null>(null);
  const deleteOpenerRef = useRef<HTMLElement | null>(null);

  const bioFieldId = useId();
  const bioCounterId = `${bioFieldId}-counter`;

  const applyProfileResult = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await fetchMyProfile(signal);
      setProfile(data);
      setLoadError(null);
    } catch (error) {
      if (signal?.aborted) return;
      if (error instanceof ProfileApiError) {
        setLoadError(error);
      } else {
        setLoadError(
          new ProfileApiError({
            status: 500,
            errorCode: "INTERNAL_ERROR",
            message: "Không thể tải hồ sơ năng lực.",
            hint: "Vui lòng thử lại.",
          }),
        );
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  const handleRetry = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    void applyProfileResult();
  }, [applyProfileResult]);

  useEffect(() => {
    const controller = new AbortController();
    fetchMyProfile(controller.signal).then(
      (data) => {
        setProfile(data);
        setLoadError(null);
        setLoading(false);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(
          error instanceof ProfileApiError
            ? error
            : new ProfileApiError({
                status: 500,
                errorCode: "INTERNAL_ERROR",
                message: "Không thể tải hồ sơ năng lực.",
                hint: "Vui lòng thử lại.",
              }),
        );
        setLoading(false);
      },
    );
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (loadError?.errorCode === "UNAUTHENTICATED") {
      router.replace("/login?returnTo=%2Fme");
    }
  }, [loadError, router]);

  const isSuspended =
    profile?.accountStatus === "SUSPENDED" ||
    loadError?.errorCode === "ACCOUNT_SUSPENDED" ||
    actionError?.errorCode === "ACCOUNT_SUSPENDED";
  const suspendedReason = isSuspended ? "Tài khoản đang bị khóa" : undefined;

  function handleMutationError(error: unknown) {
    if (error instanceof ProfileApiError) {
      setActionError(error);
      return;
    }
    setActionError(
      new ProfileApiError({
        status: 500,
        errorCode: "INTERNAL_ERROR",
        message: "Thao tác không thành công.",
        hint: "Vui lòng thử lại.",
      }),
    );
  }

  async function handleToggleReadyForTeaming() {
    if (profile === null || togglingReady || isSuspended) return;
    setTogglingReady(true);
    setActionError(null);
    try {
      const updated = await updateMyProfile({ readyForTeaming: !profile.readyForTeaming });
      setProfile(updated);
    } catch (error) {
      handleMutationError(error);
    } finally {
      setTogglingReady(false);
    }
  }

  async function handleToggleAxisPublic() {
    if (profile === null || togglingAxis || isSuspended) return;
    setTogglingAxis(true);
    setActionError(null);
    try {
      const updated = await updateMyProfile({ axisChartPublic: !profile.axisChartPublic });
      setProfile(updated);
    } catch (error) {
      handleMutationError(error);
    } finally {
      setTogglingAxis(false);
    }
  }

  function openProfileEditor() {
    if (profile === null || isSuspended) return;
    setDraftName(profile.displayName);
    setDraftBio(profile.bio ?? "");
    setNameError(undefined);
    setActionError(null);
    setEditingProfile(true);
  }

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (profile === null || savingProfile || isSuspended) return;

    const trimmedName = draftName.trim();
    if (trimmedName.length === 0 || trimmedName.length > 100) {
      setNameError("Tên hiển thị phải từ 1 đến 100 ký tự.");
      return;
    }
    setNameError(undefined);
    setSavingProfile(true);
    setActionError(null);

    try {
      const updated = await updateMyProfile({
        displayName: trimmedName,
        bio: draftBio.trim() === "" ? null : draftBio.trim(),
      });
      setProfile(updated);
      setEditingProfile(false);
    } catch (error) {
      handleMutationError(error);
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleToggleTakeawayVisibility(cardId: string, nextPublic: boolean) {
    if (profile === null || togglingCardId !== null || isSuspended) return;
    setTogglingCardId(cardId);
    setActionError(null);
    try {
      const updatedCard = await updateTakeawayCardVisibility(cardId, nextPublic);
      setProfile((prev) =>
        prev === null
          ? null
          : {
              ...prev,
              takeawayCards: prev.takeawayCards.map((item) =>
                item.takeawayCardId === cardId ? updatedCard : item,
              ),
            },
      );
    } catch (error) {
      handleMutationError(error);
    } finally {
      setTogglingCardId(null);
    }
  }

  function restoreDialogFocus(openerRef: { current: HTMLElement | null }) {
    const opener = openerRef.current;
    openerRef.current = null;
    requestAnimationFrame(() => {
      if (document.activeElement === document.body || document.activeElement === null) {
        if (opener !== null && opener.isConnected) {
          opener.focus();
        } else {
          document.getElementById(addPblButtonId)?.focus();
        }
      }
    });
  }

  function openCreatePblDialog(trigger: HTMLElement) {
    pblOpenerRef.current = trigger;
    setEditingPbl(null);
    setPblDialogOpen(true);
  }

  function openEditPblDialog(project: PblProjectItem, trigger: HTMLElement) {
    pblOpenerRef.current = trigger;
    setEditingPbl(project);
    setPblDialogOpen(true);
  }

  function closePblDialog() {
    setPblDialogOpen(false);
    restoreDialogFocus(pblOpenerRef);
  }

  function openDeletePblDialog(project: PblProjectItem, trigger: HTMLElement) {
    deleteOpenerRef.current = trigger;
    setDeletingPbl(project);
  }

  function closeDeletePblDialog() {
    setDeletingPbl(null);
    restoreDialogFocus(deleteOpenerRef);
  }

  function handlePblSaved(saved: PblProjectItem, mode: "create" | "edit") {
    setProfile((prev) => {
      if (prev === null) return null;
      if (mode === "create") {
        return { ...prev, pblProjects: [saved, ...prev.pblProjects] };
      }
      return {
        ...prev,
        pblProjects: prev.pblProjects.map((item) =>
          item.projectId === saved.projectId ? saved : item,
        ),
      };
    });
  }

  async function handleConfirmDeletePbl() {
    if (deletingPbl === null || deletingInProgress || isSuspended) return;
    const targetId = deletingPbl.projectId;
    setDeletingInProgress(true);
    setActionError(null);
    try {
      await deletePblProject(targetId);
      setProfile((prev) =>
        prev === null
          ? null
          : {
              ...prev,
              pblProjects: prev.pblProjects.filter((item) => item.projectId !== targetId),
            },
      );
      closeDeletePblDialog();
    } catch (error) {
      handleMutationError(error);
      closeDeletePblDialog();
    } finally {
      setDeletingInProgress(false);
    }
  }

  if (loading) {
    return (
      <div className={EDITORIAL_CANVAS}>
        <LoadingSkeleton variant="lines" count={2} label="Đang tải tiêu đề hồ sơ năng lực" />
        <LoadingSkeleton variant="card" count={3} label="Đang tải nội dung hồ sơ năng lực" />
      </div>
    );
  }

  if (loadError !== null) {
    if (loadError.errorCode === "UNAUTHENTICATED") {
      return (
        <div className={EDITORIAL_CANVAS}>
          <section aria-labelledby="profile-auth-heading" className="flex flex-col gap-4">
            <h1 id="profile-auth-heading" className="text-2xl font-semibold text-text">
              Hồ sơ năng lực
            </h1>
            <ErrorAlert
              title="Bạn chưa đăng nhập"
              message={loadError.message}
              hint={
                loadError.hint ?? "Đăng nhập tài khoản sinh viên để xem và quản lý hồ sơ năng lực."
              }
              correlationId={loadError.correlationId}
            />
            <div>
              <Link href="/login?returnTo=%2Fme" className={actionStyles("primary", "md")}>
                Đăng nhập ngay
              </Link>
            </div>
          </section>
        </div>
      );
    }

    if (loadError.errorCode === "ACCOUNT_SUSPENDED") {
      return (
        <div className={EDITORIAL_CANVAS}>
          <section aria-labelledby="profile-suspended-heading" className="flex flex-col gap-4">
            <h1 id="profile-suspended-heading" className="text-2xl font-semibold text-text">
              Hồ sơ năng lực
            </h1>
            <ErrorAlert
              title="Tài khoản đang bị đình chỉ"
              message={loadError.message}
              hint={
                loadError.hint ??
                "Các thao tác xem và chỉnh sửa hồ sơ tạm thời bị khóa. Liên hệ quản trị viên để được hỗ trợ."
              }
              correlationId={loadError.correlationId}
            />
          </section>
        </div>
      );
    }

    return (
      <div className={EDITORIAL_CANVAS}>
        <section aria-labelledby="profile-error-heading" className="flex flex-col gap-4">
          <h1 id="profile-error-heading" className="text-2xl font-semibold text-text">
            Hồ sơ năng lực
          </h1>
          <ErrorAlert
            title="Không thể tải hồ sơ năng lực"
            message={loadError.message}
            hint={loadError.hint}
            correlationId={loadError.correlationId}
            onRetry={handleRetry}
          />
        </section>
      </div>
    );
  }

  if (profile === null) return null;

  const verification = verificationBadgeProps(profile.verificationStatus);
  const isStudent = profile.systemRole === "STUDENT";
  const visual = profile.university ? schoolVisual(profile.university.code) : null;

  return (
    <div className={EDITORIAL_CANVAS}>
      <StudentIdentityDialog
        open={verifyingEmail}
        onClose={() => setVerifyingEmail(false)}
        initialHasStudentCodeConsent={false}
        otpOnly
        onCompleted={() => {
          void applyProfileResult();
          router.refresh();
        }}
      />
      <ActionError
        error={actionError}
        title={
          actionError?.errorCode === "ACCOUNT_SUSPENDED"
            ? "Tài khoản đang bị đình chỉ"
            : "Không thể cập nhật hồ sơ"
        }
      />

      {/* Bố cục editorial phẳng 2 cột trên desktop (cột trái sticky), 1 cột trên mobile */}
      <div className="flex min-w-0 flex-col gap-5 sm:gap-8 lg:flex-row lg:items-start lg:gap-10">
        {/* Cột trái: Thông tin định danh & cài đặt nhanh */}
        <aside className="flex min-w-0 flex-col gap-3.5 rounded-xl border border-border bg-surface p-4 sm:gap-5 sm:p-5 lg:pinned-pane lg:-ml-1 lg:w-[324px] lg:shrink-0 lg:rounded-none lg:border-0 lg:border-r lg:bg-transparent lg:p-0 lg:pr-8 lg:pl-1">
          <section
            aria-labelledby="profile-summary-heading"
            className="flex min-w-0 flex-col gap-3.5 sm:gap-5"
          >
            {profile.university && visual && (
              <div className="flex min-w-0 items-center gap-2.5 border-b border-border pb-3">
                <span
                  aria-hidden="true"
                  className="h-5 w-1 shrink-0 rounded-full"
                  style={{ backgroundColor: visual.color }}
                />
                {visual.logoSrc && (
                  <Image
                    src={visual.logoSrc}
                    alt=""
                    width={20}
                    height={20}
                    className="size-5 shrink-0 object-contain"
                  />
                )}
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                  <span className="font-mono text-xs font-semibold text-text">
                    {profile.university.code}
                  </span>
                  <span className="min-w-0 text-xs text-muted [overflow-wrap:anywhere]">
                    {profile.university.name}
                  </span>
                </div>
              </div>
            )}

            <div className="flex min-w-0 items-start gap-3.5">
              <div
                aria-hidden="true"
                className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-sm font-semibold text-primary"
              >
                {initialsOf(profile.displayName)}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <h1
                  id="profile-summary-heading"
                  className="min-w-0 text-xl font-semibold tracking-tight text-text [overflow-wrap:anywhere]"
                >
                  {profile.displayName}
                </h1>
                {profile.studentCode && (
                  <p className="font-mono text-xs text-muted">MSSV {profile.studentCode}</p>
                )}
                <p className="min-w-0 break-all text-xs text-muted">
                  {profile.schoolEmail ?? profile.email}
                </p>
              </div>
            </div>

            <div>
              <StatusBadge status={verification.status} label={verification.label} />
            </div>
            {isStudent && profile.verificationStatus === "UNVERIFIED" && (
              <Button
                variant="secondary"
                className="self-start"
                onClick={() => setVerifyingEmail(true)}
              >
                Xác thực email trường
              </Button>
            )}

            {!editingProfile && (
              <p className="min-w-0 text-sm leading-relaxed text-text [overflow-wrap:anywhere]">
                {profile.bio ? (
                  profile.bio
                ) : (
                  <span className="text-muted">Chưa có giới thiệu ngắn.</span>
                )}
              </p>
            )}

            {/* Dải tóm tắt nhanh 4 con số cho sinh viên */}
            {isStudent && (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-y border-border py-2.5 sm:grid-cols-4 sm:gap-y-3 sm:py-4 lg:grid-cols-2">
                <div className="flex flex-col-reverse gap-0.5">
                  <dt className="text-xs text-muted">Đồ án PBL</dt>
                  <dd className="font-mono text-lg font-semibold tabular-nums text-text">
                    {profile.pblProjects.length}
                  </dd>
                </div>
                <div className="flex flex-col-reverse gap-0.5">
                  <dt className="text-xs text-muted">Thành tích</dt>
                  <dd className="font-mono text-lg font-semibold tabular-nums text-text">
                    {profile.achievements.length}
                  </dd>
                </div>
                <div className="flex flex-col-reverse gap-0.5">
                  <dt className="text-xs text-muted">Thẻ tổng kết</dt>
                  <dd className="font-mono text-lg font-semibold tabular-nums text-text">
                    {profile.takeawayCards.length}
                  </dd>
                </div>
                <div className="flex flex-col-reverse gap-0.5">
                  <dt className="text-xs text-muted">Liên hệ</dt>
                  <dd className="font-mono text-lg font-semibold tabular-nums text-text">
                    {profile.contacts.length}
                  </dd>
                </div>
              </dl>
            )}

            {isStudent && profile.verificationStatus === "UNVERIFIED" && (
              <Link
                href={{ pathname: "/lecturer/link" }}
                prefetch={false}
                className="inline-flex min-h-target items-center self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
              >
                Bạn là giảng viên? Liên kết email cán bộ
              </Link>
            )}

            {/* Công tắc sẵn sàng ghép đội / NCKH (API-07) — chỉ hiển thị cho sinh viên */}
            {isStudent && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-page/60 p-2.5 sm:p-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text">Sẵn sàng ghép đội / NCKH</p>
                  <p className="text-xs text-muted">
                    {profile.readyForTeaming ? "Đang bật — nhận gợi ý ghép đội" : "Đang tắt"}
                  </p>
                </div>
                <ToggleSwitch
                  checked={profile.readyForTeaming}
                  loading={togglingReady}
                  disabled={togglingReady || isSuspended}
                  ariaLabel="Sẵn sàng ghép đội và nghiên cứu khoa học"
                  onToggle={() => void handleToggleReadyForTeaming()}
                />
              </div>
            )}

            {editingProfile ? (
              <form
                onSubmit={(event) => void handleSaveProfile(event)}
                className="flex flex-col gap-3 border-t border-border pt-4"
                noValidate
              >
                <TextField
                  label="Tên hiển thị"
                  required
                  maxLength={100}
                  value={draftName}
                  onChange={(event) => setDraftName(event.target.value)}
                  error={nameError}
                />
                <div className="flex flex-col gap-1">
                  <label htmlFor={bioFieldId} className="text-sm font-medium text-text">
                    Giới thiệu ngắn
                  </label>
                  <textarea
                    id={bioFieldId}
                    rows={3}
                    maxLength={300}
                    value={draftBio}
                    onChange={(event) => setDraftBio(event.target.value)}
                    aria-describedby={bioCounterId}
                    placeholder="Sở thích chuyên môn, kỹ năng nổi bật hoặc định hướng cuộc thi…"
                    className="w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base text-text focus:border-primary focus:outline-2 focus:outline-offset-2 focus:outline-focus"
                  />
                  <span
                    id={bioCounterId}
                    className="self-end font-mono text-xs tabular-nums text-muted"
                  >
                    {draftBio.length}/300
                  </span>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setEditingProfile(false)}
                    disabledReason={savingProfile ? "Đang lưu" : undefined}
                  >
                    Hủy
                  </Button>
                  <Button type="submit" variant="primary" size="sm" loading={savingProfile}>
                    Lưu hồ sơ
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={openProfileEditor}
                  disabledReason={suspendedReason}
                  className="min-h-touch flex-1"
                >
                  Sửa hồ sơ
                </Button>
                <Link
                  href={{ pathname: "/me/privacy" }}
                  className={`${actionStyles("text", "sm")} min-h-touch px-2`}
                >
                  Quyền dữ liệu
                </Link>
              </div>
            )}
          </section>
        </aside>

        {/* Cột phải trên desktop: Các mục năng lực theo bố cục editorial phẳng */}
        <div className="flex min-w-0 flex-1 flex-col gap-8">
          {!isStudent ? (
            <section
              aria-labelledby="staff-profile-notice-heading"
              className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-surface-page/50 p-5"
            >
              <span
                aria-hidden="true"
                className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-muted"
              >
                <Icon name="info" className="size-4" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <h2 id="staff-profile-notice-heading" className="text-base font-semibold text-text">
                  Hồ sơ năng lực học thuật dành cho sinh viên
                </h2>
                <p className="text-sm text-muted">
                  Biểu đồ tư duy, đồ án, thành tích và Thẻ tổng kết chỉ dành cho sinh viên. Bạn vẫn
                  sửa được hồ sơ cơ bản.
                </p>
              </div>
            </section>
          ) : (
            <>
              {/* Biểu đồ 4 trục tư duy (QT11) */}
              <section
                aria-labelledby="axes-heading"
                className="flex min-w-0 flex-col gap-3 border-t border-border pt-4 sm:gap-4 sm:pt-7 lg:border-t-0 lg:pt-0"
              >
                {/* Dưới sm: công tắc xuống dưới tiêu đề để không bị ép hẹp ở 375 px. */}
                <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <h2 id="axes-heading" className="text-lg font-semibold text-text">
                      Biểu đồ 4 trục tư duy
                    </h2>
                    <p className="mt-0.5 text-sm text-muted">
                      Cho thấy bạn hay góp ý về công nghệ, kinh doanh, con người hay nghiệp vụ khi
                      ghép đội. Chỉ mình bạn thấy, trừ khi bật công khai.
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium ${
                        profile.axisChartPublic
                          ? "bg-success-subtle text-success"
                          : "bg-surface-sunken text-muted"
                      }`}
                    >
                      <Icon name={profile.axisChartPublic ? "check" : "lock"} />
                      <span>{profile.axisChartPublic ? "Đang công khai" : "Đang riêng tư"}</span>
                    </span>
                    <ToggleSwitch
                      checked={profile.axisChartPublic}
                      loading={togglingAxis}
                      disabled={togglingAxis || isSuspended}
                      ariaLabel="Công khai biểu đồ 4 trục tư duy"
                      onToggle={() => void handleToggleAxisPublic()}
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-surface-page/40 p-4 sm:p-5">
                  <ThinkingAxesChart thinkingAxes={profile.thinkingAxes} hideAction={isSuspended} />
                </div>
              </section>

              {/* Đồ án học phần PBL (API-09, API-10) */}
              <section
                aria-labelledby="pbl-heading"
                className="flex min-w-0 flex-col gap-4 border-t border-border pt-7"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 id="pbl-heading" className="text-lg font-semibold text-text">
                      Đồ án học phần PBL ({profile.pblProjects.length})
                    </h2>
                    <p className="mt-0.5 text-sm text-muted">
                      PBL là học qua dự án. Thêm đồ án và sản phẩm thực hành bạn đã làm.
                    </p>
                  </div>
                  <Button
                    id={addPblButtonId}
                    variant="primary"
                    size="sm"
                    disabledReason={suspendedReason}
                    onClick={(event) => openCreatePblDialog(event.currentTarget)}
                    className="min-h-touch"
                  >
                    + Thêm đồ án
                  </Button>
                </div>

                {profile.pblProjects.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border px-4 py-5">
                    <FlatEmptyState
                      icon="inbox"
                      title="Chưa có đồ án học phần nào"
                      description="Thêm đồ án học phần hoặc sản phẩm thực hành để làm nổi bật năng lực triển khai của bạn."
                    />
                  </div>
                ) : (
                  <ExpandableList
                    items={profile.pblProjects}
                    limit={3}
                    noun="đồ án"
                    className="w-full divide-y divide-border rounded-xl border border-border bg-surface"
                  >
                    {(project) => (
                      <li
                        key={project.projectId}
                        className="flex min-w-0 flex-col gap-2 p-4 sm:p-5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <h3 className="min-w-0 text-base font-semibold text-text [overflow-wrap:anywhere]">
                              {project.title}
                            </h3>
                            {(project.course || project.semester || project.year) && (
                              <p className="mt-0.5 min-w-0 text-sm text-muted [overflow-wrap:anywhere]">
                                {[project.course, project.semester, project.year]
                                  .filter((part) => part !== null && part !== "")
                                  .join(" · ")}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {project.source === "SUGGESTED" && (
                              <StatusBadge status="OPEN" label="Gợi ý từ hệ thống" />
                            )}
                            <span
                              className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium ${
                                project.isPublic
                                  ? "bg-success-subtle text-success"
                                  : "bg-surface-sunken text-muted"
                              }`}
                            >
                              <Icon name={project.isPublic ? "check" : "lock"} />
                              <span>{project.isPublic ? "Đang công khai" : "Đang riêng tư"}</span>
                            </span>
                          </div>
                        </div>

                        {project.summary && (
                          <p className="min-w-0 text-sm leading-relaxed text-text [overflow-wrap:anywhere]">
                            {project.summary}
                          </p>
                        )}

                        {project.linkUrl && (
                          <p className="min-w-0 text-sm">
                            <a
                              href={project.linkUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-target items-center gap-1 text-primary underline [overflow-wrap:anywhere] hover:text-primary-hover"
                            >
                              <span>{project.linkUrl}</span>
                            </a>
                          </p>
                        )}

                        <div className="flex flex-wrap justify-end gap-2 pt-1">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabledReason={suspendedReason}
                            onClick={(event) => openEditPblDialog(project, event.currentTarget)}
                            className="min-h-touch"
                          >
                            Sửa
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabledReason={suspendedReason}
                            onClick={(event) => openDeletePblDialog(project, event.currentTarget)}
                            className="min-h-touch text-danger"
                          >
                            Xóa
                          </Button>
                        </div>
                      </li>
                    )}
                  </ExpandableList>
                )}
              </section>

              {/* Thành tích cuộc thi (achievements) */}
              <section
                aria-labelledby="achievements-heading"
                className="flex min-w-0 flex-col gap-4 border-t border-border pt-7"
              >
                <div className="min-w-0">
                  <h2 id="achievements-heading" className="text-lg font-semibold text-text">
                    Thành tích cuộc thi ({profile.achievements.length})
                  </h2>
                  <p className="mt-0.5 text-sm text-muted">
                    Kết quả đạt giải hoặc đi tiếp vòng sau đã công bố được ghi nhận tự động.
                  </p>
                </div>

                {profile.achievements.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border px-4 py-5">
                    <FlatEmptyState
                      icon="calendar"
                      title="Chưa có thành tích cuộc thi nào"
                      description="Các kết quả đạt giải hoặc đi tiếp vòng sau đã công bố sẽ được tổng hợp tự động tại đây."
                      action={
                        isSuspended ? undefined : (
                          <Link href="/competitions" className={actionStyles("text", "sm")}>
                            Khám phá cuộc thi
                          </Link>
                        )
                      }
                    />
                  </div>
                ) : (
                  <ExpandableList
                    items={profile.achievements}
                    limit={3}
                    noun="thành tích"
                    className="w-full divide-y divide-border rounded-xl border border-border bg-surface"
                  >
                    {(item) => (
                      <li key={item.resultId} className="flex min-w-0 flex-col gap-1.5 p-4 sm:p-5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <Link
                            href={`/competitions/${item.competitionSlug}`}
                            className="min-w-0 font-semibold text-primary underline [overflow-wrap:anywhere] hover:text-primary-hover"
                          >
                            {item.competitionTitle}
                          </Link>
                          <StatusBadge
                            status="PUBLISHED"
                            label={
                              item.awardTitle
                                ? item.awardTitle
                                : item.outcome === "AWARDED"
                                  ? "Đạt giải"
                                  : "Đi tiếp vòng sau"
                            }
                          />
                        </div>
                        <p className="text-sm text-muted">
                          {item.roundName} · Đội {item.teamName}
                          {item.publishedAt ? ` · Công bố ${formatDateVi(item.publishedAt)}` : ""}
                        </p>
                        {item.publicSummary && (
                          <p className="min-w-0 text-sm text-text [overflow-wrap:anywhere]">
                            {item.publicSummary}
                          </p>
                        )}
                      </li>
                    )}
                  </ExpandableList>
                )}
              </section>

              {/* Kho Thẻ tổng kết thảo luận (takeawayCards, API-12, QT11) */}
              <section
                aria-labelledby="takeaways-heading"
                className="flex min-w-0 flex-col gap-4 border-t border-border pt-7"
              >
                <div className="min-w-0">
                  <h2 id="takeaways-heading" className="text-lg font-semibold text-text">
                    Kho Thẻ tổng kết thảo luận ({profile.takeawayCards.length})
                  </h2>
                  <p className="mt-0.5 text-sm text-muted">
                    Thẻ tổng kết mặc định ở chế độ riêng tư; bạn chủ động chọn thẻ muốn công khai.
                  </p>
                </div>

                {profile.takeawayCards.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border px-4 py-5">
                    <FlatEmptyState
                      icon="chat"
                      title="Chưa có Thẻ tổng kết nào"
                      description="Sau mỗi phiên ghép đội 20:00, nhận định của bạn và các ý đã ghim sẽ được lưu vào kho riêng tư."
                      action={
                        isSuspended ? undefined : (
                          <Link href={{ pathname: "/drop" }} className={actionStyles("text", "sm")}>
                            Xem Phiên ghép đội
                          </Link>
                        )
                      }
                    />
                  </div>
                ) : (
                  <ExpandableList
                    items={profile.takeawayCards}
                    limit={4}
                    noun="thẻ"
                    className="w-full grid grid-cols-1 gap-3 md:grid-cols-2"
                  >
                    {(card) => {
                      const busy = togglingCardId === card.takeawayCardId;
                      return (
                        <li
                          key={card.takeawayCardId}
                          className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-surface p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h3 className="min-w-0 flex-1 text-base font-semibold text-text [overflow-wrap:anywhere]">
                              {card.prompt}
                            </h3>
                            <span
                              className={`inline-flex shrink-0 items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium ${
                                card.isPublic
                                  ? "bg-success-subtle text-success"
                                  : "bg-surface-sunken text-muted"
                              }`}
                            >
                              <Icon name={card.isPublic ? "check" : "lock"} />
                              <span>{card.isPublic ? "Đang công khai" : "Đang riêng tư"}</span>
                            </span>
                          </div>

                          <p className="min-w-0 text-sm text-text [overflow-wrap:anywhere]">
                            <span className="font-medium text-muted">Nhận định của bạn: </span>
                            {card.ownStatement}
                          </p>

                          {card.pinnedPoints.length > 0 && (
                            <ul className="flex flex-col gap-1 border-l-2 border-border pl-3 text-sm text-muted">
                              {card.pinnedPoints.map((point, index) => (
                                <li key={index} className="min-w-0 [overflow-wrap:anywhere]">
                                  <span className="font-medium text-text">
                                    {point.alias ?? "Thành viên ẩn danh"}:{" "}
                                  </span>
                                  {point.body}
                                </li>
                              ))}
                            </ul>
                          )}

                          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                            <span className="text-xs text-muted">
                              Tạo ngày {formatDateVi(card.createdAt)}
                            </span>
                            <ToggleSwitch
                              checked={card.isPublic}
                              loading={busy}
                              disabled={busy || isSuspended}
                              ariaLabel={`Công khai thẻ tổng kết: ${card.prompt}`}
                              onToggle={() =>
                                void handleToggleTakeawayVisibility(
                                  card.takeawayCardId,
                                  !card.isPublic,
                                )
                              }
                            />
                          </div>
                        </li>
                      );
                    }}
                  </ExpandableList>
                )}
              </section>

              {/* Danh bạ liên hệ đã định danh (contacts) */}
              <section
                aria-labelledby="contacts-heading"
                className="flex min-w-0 flex-col gap-4 border-t border-border pt-7"
              >
                <div className="min-w-0">
                  <h2 id="contacts-heading" className="text-lg font-semibold text-text">
                    Danh bạ ({profile.contacts.length})
                  </h2>
                  <p className="mt-0.5 text-sm text-muted">
                    Những bạn đã cùng đồng ý xem danh tính ở Bảng tin ý tưởng hoặc Phiên ghép đội.
                  </p>
                </div>

                {profile.contacts.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border px-4 py-5">
                    <FlatEmptyState
                      icon="chat"
                      title="Danh bạ đang trống"
                      description="Khi bạn và người đăng bài trên Bảng tin ý tưởng cùng đồng ý xem danh tính, liên hệ sẽ hiện tại đây."
                      action={
                        isSuspended ? undefined : (
                          <Link href={{ pathname: "/feed" }} className={actionStyles("text", "sm")}>
                            Khám phá Bảng tin
                          </Link>
                        )
                      }
                    />
                  </div>
                ) : (
                  <ExpandableList
                    items={profile.contacts}
                    limit={4}
                    noun="liên hệ"
                    className="w-full divide-y divide-border rounded-xl border border-border bg-surface"
                  >
                    {(contact) => (
                      <li
                        key={contact.connectionId}
                        className="flex min-w-0 flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-baseline gap-2">
                            <span className="min-w-0 font-medium text-text [overflow-wrap:anywhere]">
                              {contact.displayName}
                            </span>
                            {contact.university && (
                              <span className="shrink-0 font-mono text-xs font-semibold text-muted">
                                {contact.university.code}
                              </span>
                            )}
                          </div>
                          <a
                            href={`mailto:${contact.email}`}
                            className="inline-flex min-h-target min-w-0 items-center text-sm text-primary underline [overflow-wrap:anywhere] hover:text-primary-hover"
                          >
                            {contact.email}
                          </a>
                        </div>
                        {contact.revealedAt && (
                          <span className="shrink-0 text-xs text-muted">
                            Xem danh tính ngày {formatDateVi(contact.revealedAt)}
                          </span>
                        )}
                      </li>
                    )}
                  </ExpandableList>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      {isStudent && (
        <>
          <PblProjectDialog
            open={pblDialogOpen}
            project={editingPbl}
            onClose={closePblDialog}
            onSaved={handlePblSaved}
            onSuspended={(error) => setActionError(error)}
          />

          <ConfirmDialog
            open={deletingPbl !== null}
            onClose={closeDeletePblDialog}
            onConfirm={() => void handleConfirmDeletePbl()}
            title="Xóa đồ án học phần?"
            description={
              deletingPbl
                ? `Đồ án "${deletingPbl.title}" sẽ bị xóa khỏi hồ sơ năng lực và không thể khôi phục.`
                : ""
            }
            confirmLabel="Xóa đồ án"
            cancelLabel="Giữ lại"
            irreversible
            loading={deletingInProgress}
          />
        </>
      )}
    </div>
  );
}
