"use client";
// Màn hình SC-09: Không gian đội thi (/teams/[teamId]) — U05, U06, QT3.
// Tải dữ liệu thật từ API-22 (GET /api/v1/teams/{teamId}), phân tách quyền Trưởng nhóm và Thành viên,
// hỗ trợ sao chép mã/đường dẫn mời và tạo lại mã mời có hộp thoại xác nhận không hoàn tác (API-23).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  Button,
  ConfirmDialog,
  CountdownTimer,
  DataTable,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  NotFoundState,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import {
  ClientApiError,
  getTeamSpace,
  isClientApiError,
  regenerateTeamInviteCode,
  type TeamMemberItem,
  type TeamSpaceData,
} from "@/lib/teams/api-client";
import {
  clearAllOneTimeInviteLinks,
  clearOneTimeInviteLink,
  purgeForeignInviteLinks,
  readOneTimeInviteLink,
  rememberOneTimeInviteLink,
} from "@/lib/teams/invite-link-storage";
import type { StudentIdentityState } from "@/lib/teams/server-data";
import {
  describeEligibilityMissingItems,
  describeTeamStatusLabel,
  describeVerificationBadge,
  formatTeamMemberRole,
  formatTeamSource,
  formatVietnamDateTime,
  isInviteExpiredAt,
  scheduleInviteExpirationTimer,
} from "@/lib/teams/view-models";

import { TeamResearchPanel } from "@/components/research/team-research-panel";
import { StudentIdentityDialog, type StudentIdentityOutcome } from "./student-identity-dialog";
import { TeamApplicationsPanel } from "./team-applications-panel";
import { TeamRecruitmentPanel } from "./team-recruitment-panel";

export interface TeamWorkspaceViewProps {
  readonly teamId: string;
  readonly currentUserId: string;
  readonly initialIdentity: StudentIdentityState | null;
  /** Mốc giờ máy chủ (ISO UTC) để đồng hồ đếm ngược đồng bộ và không lệch SSR. */
  readonly serverNowIso?: string;
  /** Cờ thông báo khi vừa tạo đội hoặc vừa gia nhập đội thành công. */
  readonly bannerNotice?: "created" | "joined" | null;
  /** Dữ liệu truyền sẵn cho kiểm thử hoặc render không gọi mạng. */
  readonly initialTeam?: TeamSpaceData | null;
  readonly initialError?: ClientApiError | null;
  readonly initialOneTimeInviteLink?: string | null;
}

export function TeamWorkspaceView({
  teamId,
  currentUserId,
  initialIdentity,
  serverNowIso,
  bannerNotice = null,
  initialTeam,
  initialError = null,
  initialOneTimeInviteLink,
}: TeamWorkspaceViewProps) {
  const router = useRouter();
  const [team, setTeam] = useState<TeamSpaceData | null>(initialTeam ?? null);
  const [loading, setLoading] = useState(initialTeam === undefined && initialError === null);
  const [loadError, setLoadError] = useState<ClientApiError | null>(initialError);
  const [identity, setIdentity] = useState<StudentIdentityState | null>(initialIdentity);
  const [dismissedBanner, setDismissedBanner] = useState(false);

  const [oneTimeInviteLink, setOneTimeInviteLink] = useState<string | null>(
    initialOneTimeInviteLink ?? null,
  );
  const [serverAnchorIso, setServerAnchorIso] = useState<string | undefined>(serverNowIso);
  const [expiredInviteKey, setExpiredInviteKey] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [regenerateDialogOpen, setRegenerateDialogOpen] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [regenerateError, setRegenerateError] = useState<ClientApiError | null>(null);
  const [identityDialogOpen, setIdentityDialogOpen] = useState(false);
  const [identityFeedback, setIdentityFeedback] = useState<string | null>(null);

  const fetchSeqRef = useRef(0);
  const regenerateInFlightRef = useRef(false);
  const serverOffsetMsRef = useRef(0);

  const syncOneTimeInviteLink = useCallback(
    (data: TeamSpaceData, referenceNowIso?: string) => {
      const referenceNowMs =
        referenceNowIso !== undefined ? Date.parse(referenceNowIso) : Number.NaN;
      const expiredNow = data.invite !== null && isInviteExpiredAt(data.invite, referenceNowMs);
      if (data.status === "WITHDRAWN" || data.invite === null || expiredNow) {
        clearOneTimeInviteLink(teamId);
        setOneTimeInviteLink(null);
        return;
      }
      if (initialOneTimeInviteLink !== undefined) return;
      const stored = readOneTimeInviteLink({
        teamId,
        userId: currentUserId,
        expectedInviteCode: data.invite.code,
        expectedExpiresAt: data.invite.expiresAt,
      });
      setOneTimeInviteLink(stored);
    },
    [currentUserId, initialOneTimeInviteLink, teamId],
  );

  // Dọn ngay mọi bản lưu đường dẫn mời thuộc tài khoản khác trong cùng tab.
  useEffect(() => {
    purgeForeignInviteLinks(currentUserId);
  }, [currentUserId]);

  const loadTeamSpace = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setLoadError(null);
    let responseServerDate: string | undefined;
    try {
      const data = await getTeamSpace(teamId, {
        onServerDate: (dateIso) => {
          responseServerDate = dateIso;
        },
      });
      if (seq !== fetchSeqRef.current) return;
      if (responseServerDate !== undefined) {
        setServerAnchorIso(responseServerDate);
      }
      setTeam(data);
      syncOneTimeInviteLink(data, responseServerDate ?? serverAnchorIso);
    } catch (error) {
      if (seq !== fetchSeqRef.current) return;
      if (isClientApiError(error)) {
        if (error.statusCode === 401 || error.errorCode === "ACCOUNT_SUSPENDED") {
          clearAllOneTimeInviteLinks();
          setOneTimeInviteLink(null);
        } else if (error.statusCode === 404) {
          clearOneTimeInviteLink(teamId);
          setOneTimeInviteLink(null);
        }
      }
      setLoadError(
        isClientApiError(error)
          ? error
          : new ClientApiError({
              statusCode: 0,
              errorCode: "NETWORK_ERROR",
              message: "Không tải được thông tin không gian đội.",
              hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
            }),
      );
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [serverAnchorIso, syncOneTimeInviteLink, teamId]);

  useEffect(() => {
    if (initialTeam !== undefined || initialError !== null) return undefined;
    const seq = ++fetchSeqRef.current;
    const controller = new AbortController();
    let responseServerDate: string | undefined;
    void getTeamSpace(teamId, {
      signal: controller.signal,
      onServerDate: (dateIso) => {
        responseServerDate = dateIso;
      },
    })
      .then((data) => {
        if (seq !== fetchSeqRef.current || controller.signal.aborted) return;
        if (responseServerDate !== undefined) {
          setServerAnchorIso(responseServerDate);
        }
        setTeam(data);
        setLoadError(null);
        syncOneTimeInviteLink(data, responseServerDate ?? serverNowIso);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (seq !== fetchSeqRef.current || controller.signal.aborted) return;
        if (isClientApiError(error)) {
          if (error.statusCode === 401 || error.errorCode === "ACCOUNT_SUSPENDED") {
            clearAllOneTimeInviteLinks();
            setOneTimeInviteLink(null);
          } else if (error.statusCode === 404) {
            clearOneTimeInviteLink(teamId);
            setOneTimeInviteLink(null);
          }
        }
        setLoadError(
          isClientApiError(error)
            ? error
            : new ClientApiError({
                statusCode: 0,
                errorCode: "NETWORK_ERROR",
                message: "Không tải được thông tin không gian đội.",
                hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
              }),
        );
        setLoading(false);
      });
    return () => controller.abort();
  }, [initialTeam, initialError, serverNowIso, syncOneTimeInviteLink, teamId]);

  const currentInvite = team?.invite ?? null;
  const currentInviteKey =
    currentInvite !== null ? `${currentInvite.code}:${currentInvite.expiresAt}` : null;

  // Đồng bộ mốc giờ máy chủ và hẹn giờ chuyển trạng thái hết hạn mã mời theo thời gian thực mà không cần reload trang.
  useEffect(() => {
    const anchorMs = serverAnchorIso !== undefined ? Date.parse(serverAnchorIso) : Number.NaN;
    const serverOffsetMs = Number.isFinite(anchorMs) ? anchorMs - Date.now() : 0;
    serverOffsetMsRef.current = serverOffsetMs;

    if (currentInvite === null || currentInviteKey === null || team?.status === "WITHDRAWN") {
      return undefined;
    }

    if (currentInvite.isExpired) {
      clearOneTimeInviteLink(teamId);
      return undefined;
    }

    return scheduleInviteExpirationTimer({
      expiresAt: currentInvite.expiresAt,
      serverOffsetMs,
      onExpire: () => {
        clearOneTimeInviteLink(teamId);
        setOneTimeInviteLink(null);
        setCopyFeedback(null);
        setExpiredInviteKey(currentInviteKey);
      },
    });
  }, [currentInvite, currentInviteKey, serverAnchorIso, team?.status, teamId]);

  async function copyToClipboard(text: string, label: string) {
    if (
      currentInvite !== null &&
      isInviteExpiredAt(currentInvite, Date.now() + serverOffsetMsRef.current)
    ) {
      clearOneTimeInviteLink(teamId);
      setOneTimeInviteLink(null);
      setCopyFeedback(null);
      if (currentInviteKey !== null) {
        setExpiredInviteKey(currentInviteKey);
      }
      return;
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
        await navigator.clipboard.writeText(text);
        setCopyFeedback(`Đã sao chép ${label}.`);
        return;
      }
    } catch {
      // Fallback thông báo khi trình duyệt không cấp quyền clipboard.
    }
    setCopyFeedback(
      `Trình duyệt chưa cấp quyền sao chép tự động. Hãy bôi đen và sao chép ${label}.`,
    );
  }

  async function handleConfirmRegenerate() {
    if (regenerateInFlightRef.current || regenerating) return;
    regenerateInFlightRef.current = true;
    setRegenerating(true);
    setRegenerateError(null);
    try {
      const regenerated = await regenerateTeamInviteCode(teamId, {
        onServerDate: (dateIso) => {
          setServerAnchorIso(dateIso);
        },
      });
      rememberOneTimeInviteLink({
        teamId,
        userId: currentUserId,
        inviteCode: regenerated.inviteCode,
        inviteLink: regenerated.inviteLink,
        expiresAt: regenerated.inviteExpiresAt,
      });
      setTeam((prev) =>
        prev === null
          ? null
          : {
              ...prev,
              invite: {
                code: regenerated.inviteCode,
                expiresAt: regenerated.inviteExpiresAt,
                isExpired: false,
                hasInviteLink: true,
              },
            },
      );
      setOneTimeInviteLink(regenerated.inviteLink);
      setRegenerateDialogOpen(false);
      setCopyFeedback(
        `Đã tạo mã mời mới ${regenerated.inviteCode}. Mã và đường dẫn cũ đã hết hiệu lực ngay.`,
      );
      await loadTeamSpace();
    } catch (error) {
      setRegenerateError(
        isClientApiError(error)
          ? error
          : new ClientApiError({
              statusCode: 0,
              errorCode: "NETWORK_ERROR",
              message: "Không thể tạo lại mã mời lúc này.",
              hint: "Kiểm tra kết nối mạng rồi thử lại.",
            }),
      );
    } finally {
      regenerateInFlightRef.current = false;
      setRegenerating(false);
    }
  }

  function handleIdentityCompleted(outcome: StudentIdentityOutcome) {
    setIdentity((prev) =>
      prev === null
        ? null
        : {
            ...prev,
            verificationStatus: outcome.verificationStatus,
            hasValidIdentity: true,
            schoolEmail: outcome.schoolEmail ?? prev.schoolEmail,
          },
    );
    setIdentityFeedback("Đã xác thực email trường thành công.");
    void loadTeamSpace();
    router.refresh();
  }

  // --- Trạng thái Loading ---
  if (loading && team === null) {
    return (
      <div className="flex flex-col gap-6">
        <LoadingSkeleton variant="lines" count={2} label="Đang tải không gian đội thi" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <LoadingSkeleton variant="table" count={3} label="Đang tải danh sách thành viên" />
          <LoadingSkeleton variant="card" count={1} label="Đang tải thông tin mã mời" />
        </div>
      </div>
    );
  }

  // --- Trạng thái 404 / Không thuộc đội (QT10 chống IDOR) ---
  if (loadError !== null && loadError.statusCode === 404) {
    return <NotFoundState headingLevel={1} backHref="/teams" backLabel="Về Đội của tôi" />;
  }

  // --- Trạng thái lỗi tải dữ liệu (401, 5xx, mạng) ---
  if (loadError !== null || team === null) {
    const error = loadError ?? {
      errorCode: "UNKNOWN_ERROR",
      message: "Không tải được thông tin đội.",
      hint: "Tải lại trang hoặc quay về Đội của tôi.",
      correlationId: null,
    };
    return (
      <div className="flex flex-col gap-5">
        <Link
          href={{ pathname: "/teams" }}
          className="inline-flex min-h-touch w-fit items-center gap-1.5 text-sm font-medium text-primary hover:underline underline-offset-4"
        >
          <span aria-hidden="true">←</span>
          <span>Quay lại Đội của tôi</span>
        </Link>
        <ErrorAlert
          title="Không tải được không gian đội"
          message={error.message}
          hint={error.hint}
          correlationId={error.correlationId}
          onRetry={error.errorCode === "UNAUTHENTICATED" ? undefined : () => void loadTeamSpace()}
          retrying={loading}
        />
        {error.errorCode === "UNAUTHENTICATED" && (
          <Link
            href={{ pathname: "/login", query: { returnTo: `/teams/${teamId}` } }}
            className={actionStyles("primary")}
          >
            Đăng nhập lại
          </Link>
        )}
      </div>
    );
  }

  const isLeader = team.myRole === "LEADER";
  const isWithdrawn = team.status === "WITHDRAWN";
  const leaderMember = team.members.find((member) => member.role === "LEADER") ?? null;
  const sourceLabel = formatTeamSource(team.source);
  const missingItems = isWithdrawn
    ? []
    : describeEligibilityMissingItems(
        team.eligibility,
        team.competition,
        team.members.map((m) => m.university),
      );
  const uniqueSchoolCodes = [...new Set(team.members.map((m) => m.university.code))];

  const memberColumns: readonly DataTableColumn<TeamMemberItem>[] = [
    {
      key: "member",
      header: "Thành viên",
      cell: (member) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-text">{member.fullName}</span>
          {member.userId === currentUserId && (
            <span className="rounded-sm bg-primary-subtle px-1.5 py-0.5 text-xs font-semibold text-primary">
              Bạn
            </span>
          )}
        </div>
      ),
    },
    {
      key: "university",
      header: "Trường thành viên",
      cell: (member) => (
        <div className="flex flex-col">
          <span className="font-medium text-text">{member.university.code}</span>
          <span className="text-sm text-muted">{member.university.name}</span>
        </div>
      ),
    },
    {
      key: "role",
      header: "Vai trò",
      cell: (member) => (
        <span className={member.role === "LEADER" ? "font-semibold text-text" : "text-muted"}>
          {formatTeamMemberRole(member.role)}
        </span>
      ),
    },
    {
      key: "verification",
      header: "Xác thực",
      cell: (member) => {
        const badge = describeVerificationBadge(member.verificationStatus);
        return <StatusBadge status={badge.statusKey} label={badge.label} />;
      },
    },
  ];

  const invite = team.invite;
  const inviteKey = invite !== null ? `${invite.code}:${invite.expiresAt}` : null;
  const serverAnchorMs = serverAnchorIso !== undefined ? Date.parse(serverAnchorIso) : Number.NaN;
  const inviteExpired =
    invite !== null &&
    (invite.isExpired ||
      expiredInviteKey === inviteKey ||
      isInviteExpiredAt(invite, serverAnchorMs));
  const requiresInterSchool = team.competition.minUniversities > 1;
  const hasOpenSlot = team.eligibility.hasOpenSlot;
  const canCopyLink = !inviteExpired && oneTimeInviteLink !== null;

  return (
    <div className="flex flex-col gap-6">
      <nav
        aria-label="Đường dẫn quay lại"
        className="flex flex-wrap items-center justify-between gap-2"
      >
        <Link
          href={{ pathname: "/teams" }}
          className="inline-flex min-h-touch items-center gap-1.5 text-sm font-medium text-primary hover:text-primary-hover hover:underline underline-offset-4"
        >
          <span aria-hidden="true">←</span>
          <span>Đội của tôi</span>
        </Link>
        <Button
          variant="secondary"
          size="sm"
          loading={loading}
          onClick={() => void loadTeamSpace()}
        >
          Làm mới dữ liệu
        </Button>
      </nav>

      {/* Thông báo sau khi tạo hoặc gia nhập thành công */}
      {bannerNotice !== null && !dismissedBanner && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start justify-between gap-3 rounded-lg border border-success/30 bg-success-subtle px-4 py-3.5 text-sm text-success"
        >
          <div className="flex items-start gap-2.5">
            <Icon name="check" className="mt-0.5" />
            <p>
              {bannerNotice === "created"
                ? "Đội thi đã được tạo thành công. Hãy sao chép mã mời hoặc đường dẫn mời ở mục Mã mời vào đội để gửi cho đồng đội."
                : requiresInterSchool
                  ? "Bạn đã gia nhập đội thi thành công. Điều kiện quy mô và liên trường đã được cập nhật."
                  : "Bạn đã gia nhập đội thi thành công. Quy mô đội đã được cập nhật."}
            </p>
          </div>
          <button
            type="button"
            aria-label="Ẩn thông báo"
            onClick={() => setDismissedBanner(true)}
            className="inline-flex min-h-touch min-w-touch items-center justify-center rounded-sm text-success hover:bg-surface md:min-h-target md:min-w-target"
          >
            <Icon name="x" />
          </button>
        </div>
      )}

      {identityFeedback !== null && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-2.5 rounded-lg border border-success/30 bg-success-subtle px-4 py-3 text-sm text-success"
        >
          <Icon name="check" className="mt-0.5" />
          <span>{identityFeedback}</span>
        </div>
      )}

      {/* Header Banner không gian đội */}
      <header className="flex flex-col gap-4 rounded-xl bg-hero px-5 py-6 sm:px-8 sm:py-7">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={team.status} label={describeTeamStatusLabel(team.status)} />
              <span className="rounded-sm bg-surface px-2.5 py-0.5 text-sm font-medium text-text">
                {team.competition.title}
              </span>
              {sourceLabel !== null && (
                <span className="rounded-sm bg-surface-sunken px-2.5 py-0.5 text-sm text-muted">
                  {sourceLabel}
                </span>
              )}
              {team.sourceConnectionId && (
                <Link
                  href={{ pathname: `/connections/${team.sourceConnectionId}` }}
                  className="inline-flex min-h-target items-center text-sm font-medium text-primary underline underline-offset-4"
                >
                  Xem lịch sử trao đổi
                </Link>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl text-text">{team.name}</h1>

            <p className="text-sm text-muted sm:text-base">
              {leaderMember !== null && (
                <>
                  Trưởng nhóm:{" "}
                  <strong className="font-semibold text-text">
                    {leaderMember.fullName} ({leaderMember.university.code})
                  </strong>
                  {" · "}
                </>
              )}
              Quy mô:{" "}
              <strong className="font-semibold text-text tabular-nums">
                {team.competition.minTeamSize}–{team.competition.maxTeamSize} sinh viên
              </strong>
              {requiresInterSchool && (
                <>
                  , tối thiểu{" "}
                  <strong className="font-semibold text-text tabular-nums">
                    {team.competition.minUniversities} trường Đại học Đà Nẵng
                  </strong>
                </>
              )}
              {" · Hạn đăng ký: "}
              <strong className="font-semibold text-text tabular-nums">
                {formatVietnamDateTime(team.competition.registrationDeadline)}
              </strong>
              .
            </p>
          </div>
        </div>
      </header>

      {/* Bố cục chính 2 cột trên desktop, 1 cột trên mobile 375px */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Cột trái: Điều kiện QT3 + Danh sách thành viên + Vòng thi hiện tại */}
        <div className="flex min-w-0 flex-col gap-6">
          {/* Trạng thái điều kiện liên trường QT3 */}
          {isWithdrawn ? (
            <section
              aria-label="Trạng thái đội"
              className="flex items-start gap-3 rounded-lg border border-border bg-surface-sunken p-4 text-sm text-muted"
            >
              <Icon name="info" className="mt-0.5" />
              <p>Đội đã rút khỏi cuộc thi. Thông tin thành viên chỉ được giữ ở chế độ xem lại.</p>
            </section>
          ) : team.eligibility.eligible ? (
            <section
              aria-label="Điều kiện dự thi"
              className="flex items-start gap-3 rounded-lg border border-success/30 bg-success-subtle p-4"
            >
              <Icon name="check" className="mt-0.5 text-success" />
              <div className="flex flex-col gap-1">
                <h2 className="text-base text-success">
                  {requiresInterSchool
                    ? "Đội đã đủ điều kiện quy mô và liên trường để dự thi"
                    : "Đội đã đủ điều kiện quy mô để dự thi"}
                </h2>
                <p className="text-sm text-text">
                  Hiện có{" "}
                  <strong className="font-semibold tabular-nums">
                    {team.eligibility.memberCount}/{team.competition.maxTeamSize}
                  </strong>{" "}
                  {requiresInterSchool ? (
                    <>
                      thành viên đến từ{" "}
                      <strong className="font-semibold tabular-nums">
                        {team.eligibility.universityCount}
                      </strong>{" "}
                      trường ({uniqueSchoolCodes.join(", ")}).
                    </>
                  ) : (
                    "thành viên."
                  )}
                </p>
              </div>
            </section>
          ) : (
            <section
              aria-label="Điều kiện dự thi còn thiếu"
              className="flex items-start gap-3 rounded-lg border border-warning-strong/40 bg-warning-subtle p-4"
            >
              <Icon name="alert" className="mt-0.5 text-warning-strong" />
              <div className="flex flex-col gap-1.5">
                <h2 className="text-base text-warning">
                  Đội chưa đủ điều kiện dự thi trước khi nộp bài
                </h2>
                <ul className="list-disc space-y-1 pl-5 text-sm text-text">
                  {missingItems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          {/* Danh sách thành viên */}
          <section
            aria-labelledby="team-members-heading"
            className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="team-members-heading" className="text-xl text-text">
                Danh sách thành viên ({team.eligibility.memberCount}/{team.competition.maxTeamSize})
              </h2>
              {requiresInterSchool && (
                <p className="text-sm text-muted tabular-nums">
                  Liên trường: {team.eligibility.universityCount}/{team.competition.minUniversities}{" "}
                  trường{uniqueSchoolCodes.length > 0 ? ` (${uniqueSchoolCodes.join(", ")})` : ""}
                </p>
              )}
            </div>

            <DataTable
              caption="Danh sách thành viên đội thi"
              hideCaption
              columns={memberColumns}
              rows={team.members}
              rowKey={(member) => member.userId}
              empty="Chưa có thành viên nào trong đội."
            />

            <p className="text-sm text-muted">
              {isLeader
                ? "Các thao tác chuyển quyền Trưởng nhóm, loại thành viên và rời đội sẽ được mở khi dịch vụ quản lý thành viên hoàn tất."
                : "Thao tác rời đội sẽ được mở khi dịch vụ quản lý thành viên hoàn tất."}
            </p>
          </section>

          {/* Vòng thi hiện tại & Gợi ý mở rộng đội */}
          {team.currentRound !== null && (
            <section
              aria-labelledby="current-round-heading"
              className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="current-round-heading" className="text-lg text-text">
                  Vòng thi hiện tại: {team.currentRound.name}
                </h2>
                <StatusBadge status={team.currentRound.status} />
              </div>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted">Mở vòng (GMT+7)</dt>
                  <dd className="font-medium text-text tabular-nums">
                    {formatVietnamDateTime(team.currentRound.opensAt)}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted">Hạn nộp bài (GMT+7)</dt>
                  <dd className="font-medium text-text tabular-nums">
                    {formatVietnamDateTime(team.currentRound.submissionDeadline)}
                  </dd>
                </div>
              </dl>
              {!isWithdrawn && (
                <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
                  {/* Lối vào SC-10 từ không gian đội; quyền soạn/nộp vẫn do trang và API kiểm tra. */}
                  <Link
                    href={{
                      pathname: `/teams/${teamId}/submissions/${team.currentRound.id}`,
                    }}
                    prefetch={false}
                    className={actionStyles("primary", "sm")}
                  >
                    Soạn hồ sơ vòng này
                    <Icon name="arrow-right" />
                  </Link>
                  <Link
                    href={{ pathname: `/teams/${teamId}/mentoring` }}
                    prefetch={false}
                    className={actionStyles("secondary", "sm")}
                  >
                    Lịch cố vấn và góp ý
                  </Link>
                  {isLeader &&
                    team.status === "RECRUITING" &&
                    hasOpenSlot &&
                    team.eligibility.memberCount < team.competition.maxTeamSize && (
                      <Link
                        href={`/drop?teamId=${encodeURIComponent(team.teamId)}&competitionId=${encodeURIComponent(team.competition.id)}`}
                        className={actionStyles("secondary", "sm")}
                      >
                        Tìm đồng đội khác trường ở Phiên ghép đội
                        <Icon name="arrow-right" />
                      </Link>
                    )}
                </div>
              )}
            </section>
          )}
        </div>

        {/* Cột phải: Mã mời (chỉ Trưởng nhóm) hoặc tóm tắt quyền hạn (Thành viên) */}
        <aside className="flex flex-col gap-5">
          {isLeader && !isWithdrawn && invite !== null ? (
            <section
              aria-labelledby="team-invite-heading"
              className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="team-invite-heading" className="text-lg text-text">
                  Mã mời vào đội
                </h2>
                {inviteExpired ? (
                  <StatusBadge status="EXPIRED" label="Đã hết hạn" />
                ) : (
                  <span className="text-sm text-muted tabular-nums">
                    Hết hạn {formatVietnamDateTime(invite.expiresAt)}
                  </span>
                )}
              </div>

              {!hasOpenSlot && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-md border border-info/30 bg-info-subtle p-3 text-sm text-info"
                >
                  <Icon name="info" className="mt-0.5" />
                  <span>
                    Đội đã đủ sĩ số tối đa ({team.eligibility.memberCount}/
                    {team.competition.maxTeamSize}). Không thể mời thêm thành viên.
                  </span>
                </div>
              )}

              <div className="flex flex-col items-center justify-center rounded-md border border-border bg-surface-sunken px-4 py-4">
                <span className="text-sm text-muted">Mã mời 6 ký tự</span>
                <p
                  data-testid="team-invite-code"
                  className="mt-1 font-mono text-2xl font-semibold tracking-[0.18em] text-text tabular-nums"
                >
                  {invite.code}
                </p>
              </div>

              <div className="flex flex-col gap-2.5">
                <Button
                  variant="primary"
                  size="sm"
                  disabledReason={inviteExpired ? "Mã đã hết hạn, hãy tạo mã mới." : undefined}
                  onClick={() => void copyToClipboard(invite.code, `mã mời ${invite.code}`)}
                  className="w-full"
                >
                  Sao chép mã mời
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabledReason={
                    !canCopyLink
                      ? inviteExpired
                        ? "Đường dẫn đã hết hạn."
                        : "Tạo lại mã để nhận đường dẫn mới."
                      : undefined
                  }
                  onClick={() => {
                    if (oneTimeInviteLink !== null) {
                      void copyToClipboard(oneTimeInviteLink, "đường dẫn mời");
                    }
                  }}
                  className="w-full"
                >
                  Sao chép đường dẫn mời
                </Button>

                {!inviteExpired && !canCopyLink && invite.hasInviteLink && (
                  <p className="text-sm text-muted">
                    Vì lý do bảo mật, đường dẫn mời chỉ hiển thị một lần ngay sau khi tạo hoặc tạo
                    lại mã. Bạn luôn có thể gửi mã{" "}
                    <strong className="font-mono text-text">{invite.code}</strong> ở trên cho đồng
                    đội.
                  </p>
                )}
              </div>

              {copyFeedback !== null && (
                <p
                  role="status"
                  aria-live="polite"
                  className="rounded-md bg-success-subtle px-3 py-2 text-sm text-success"
                >
                  {copyFeedback}
                </p>
              )}

              <div className="border-t border-border pt-3">
                <Button
                  variant="secondary"
                  size="sm"
                  disabledReason={!hasOpenSlot ? "Đội đã đủ thành viên tối đa." : undefined}
                  onClick={() => {
                    setRegenerateError(null);
                    setRegenerateDialogOpen(true);
                  }}
                  className="w-full border-danger text-danger hover:border-danger hover:bg-danger-subtle hover:text-danger"
                >
                  Tạo lại mã mời…
                </Button>
              </div>
            </section>
          ) : (
            <section
              aria-labelledby="member-role-heading"
              className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 shadow-sm"
            >
              <h2 id="member-role-heading" className="text-lg text-text">
                Quyền hạn của bạn trong đội
              </h2>
              <p className="text-sm text-muted">
                Bạn đang tham gia với vai trò{" "}
                <strong className="font-semibold text-text">
                  {formatTeamMemberRole(team.myRole)}
                </strong>
                .
              </p>
              {!isLeader && (
                <p className="text-sm text-muted">
                  Chỉ Trưởng nhóm{" "}
                  {leaderMember !== null ? (
                    <strong className="font-semibold text-text">{leaderMember.fullName}</strong>
                  ) : (
                    ""
                  )}{" "}
                  có quyền xem, chia sẻ hoặc tạo lại mã mời vào đội và thực hiện nộp bài chính thức.
                </p>
              )}
            </section>
          )}

          {!isWithdrawn && isLeader && (
            <TeamApplicationsPanel teamId={teamId} onAccepted={() => void loadTeamSpace()} />
          )}
          {/* Đổi khóa theo số thành viên: nhận một đơn thì số người cần của tin giảm theo. */}
          {!isWithdrawn && <TeamRecruitmentPanel key={team.eligibility.memberCount} team={team} />}

          <TeamResearchPanel team={team} />

          {/* Đồng hồ đếm ngược hạn đăng ký đồng bộ giờ máy chủ */}
          {!isWithdrawn && (serverAnchorIso ?? serverNowIso) !== undefined && (
            <CountdownTimer
              deadline={team.competition.registrationDeadline}
              serverTime={(serverAnchorIso ?? serverNowIso)!}
              mode="deadline"
              label="Hạn đăng ký cuộc thi"
              expiredLabel="Đã hết hạn đăng ký"
            />
          )}

          {/* Gợi ý xác minh email trường nếu thành viên hiện tại đang UNVERIFIED */}
          {identity !== null && identity.verificationStatus === "UNVERIFIED" && (
            <section
              aria-labelledby="upgrade-verification-heading"
              className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 shadow-sm"
            >
              <h2 id="upgrade-verification-heading" className="text-base text-text">
                Nâng cấp huy hiệu xác thực trường
              </h2>
              <p className="text-sm text-muted">
                Tài khoản của bạn đang ở trạng thái Chờ đối chiếu. Xác minh bằng OTP email trường
                Đại học Đà Nẵng để nhận huy hiệu Đã xác thực trường ngay.
              </p>
              <div>
                <Button variant="secondary" size="sm" onClick={() => setIdentityDialogOpen(true)}>
                  Xác minh bằng email trường
                </Button>
              </div>
            </section>
          )}
        </aside>
      </div>

      {/* Hộp thoại xác nhận tạo lại mã mời (không thể hoàn tác) */}
      <ConfirmDialog
        open={regenerateDialogOpen}
        onClose={() => {
          if (!regenerating) setRegenerateDialogOpen(false);
        }}
        onConfirm={() => void handleConfirmRegenerate()}
        irreversible
        title="Tạo mã mời mới?"
        description={
          invite !== null
            ? `Mã ${invite.code} và đường dẫn mời cũ sẽ ngừng dùng được ngay lập tức. Ai chưa gia nhập đội sẽ cần mã hoặc đường dẫn mới.`
            : "Mã mời và đường dẫn mời cũ sẽ ngừng dùng được ngay lập tức."
        }
        confirmLabel="Tạo mã mới"
        loading={regenerating}
      >
        {regenerateError !== null && (
          <ErrorAlert
            message={regenerateError.message}
            hint={regenerateError.hint}
            correlationId={regenerateError.correlationId}
          />
        )}
      </ConfirmDialog>

      {identity !== null && (
        <StudentIdentityDialog
          open={identityDialogOpen}
          onClose={() => setIdentityDialogOpen(false)}
          otpOnly
          contextReason="Xác minh nhanh bằng mã OTP 6 số gửi tới email trường Đại học Đà Nẵng để cập nhật huy hiệu Đã xác thực trường."
          initialHasStudentCodeConsent={identity.hasStudentCodeConsent}
          onCompleted={handleIdentityCompleted}
        />
      )}
    </div>
  );
}
