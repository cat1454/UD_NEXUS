"use client";
// Màn hình Chi tiết cuộc thi (SC-02, T-042, G02):
// - Gọi GET /api/v1/competitions/[slug] (API-17) và gắn link tải thể lệ API-18.
// - Bố cục: Hero (kèm 2 nút CTA đăng ký), (1) Bảng tóm lược 4 hạng mục, (2) Dòng thời gian vòng thi ngang,
//   (3) Thể lệ & Tiêu chí thu gọn, (4) Lịch Phiên ghép đội.
import type { Route } from "next";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import {
  Button,
  Dialog,
  EmptyState,
  ErrorAlert,
  Icon,
  NotFoundState,
  StatusBadge,
} from "@/components/ui";
import { actionStyles, disabledStyles } from "@/components/ui/action-styles";
import type { CountdownTone } from "@/components/ui/countdown";
import { cx } from "@/components/ui/cx";
import { computeRemainingSeconds } from "@/components/ui/countdown";
import { resolveServerOffsetMs, startDeadlineCountdown } from "@/lib/competitions/detail-countdown";
import {
  buildCompetitionLoginUrl,
  buildDropRegisterHref,
  buildHasTeamHref,
  buildRulesDownloadFilename,
  isSafeRulesFileUrl,
  parseCompetitionDetail,
  resolveRegistrationAvailability,
  formatCompetitionStatusLabel,
  formatCompetitionTemplate,
  formatDropSessionStatusLabel,
  formatInterSchoolRule,
  formatOrganizerUnitType,
  formatRoundStatusLabel,
  formatTeamSizeRange,
  formatVietnamDateTimeGmt7,
  resolveDropSessionBadgeStatus,
  resolveRoundBadgeStatus,
  summarizeRegistrationDeadline,
  type CompetitionDetailData,
} from "@/lib/competitions/detail-view-models";

import { CompetitionDetailSkeleton } from "./competition-detail-skeleton";

const DEADLINE_BADGE_TONE_CLASSES: Record<CountdownTone, string> = {
  normal: "bg-surface-sunken text-muted",
  warning: "bg-warning-subtle text-warning",
  critical: "bg-danger-subtle text-danger",
  expired: "bg-surface-sunken text-muted",
};

const DEADLINE_ICON_TONE_CLASSES: Record<CountdownTone, string> = {
  normal: "text-primary",
  warning: "text-warning-strong",
  critical: "text-danger",
  expired: "text-muted",
};

type LoadState =
  | { readonly kind: "loading" }
  | {
      readonly kind: "ready";
      readonly data: CompetitionDetailData;
      /** Độ lệch giờ máy chủ − máy khách, tính đúng 1 lần khi nhận dữ liệu API-17 và không đổi nữa. */
      readonly serverOffsetMs: number;
    }
  | { readonly kind: "not-found" }
  | {
      readonly kind: "error";
      readonly message: string;
      readonly hint: string;
      readonly correlationId?: string;
    };

type GuestActionIntent = "team" | "drop";

export type ViewerCtaState = "guest" | "eligible-student" | "suspended" | "ineligible-role";

export interface CompetitionDetailViewProps {
  readonly slug: string;
  /** `true` nếu phiên đã xác thực là sinh viên hợp lệ; `null` để kiểm tra qua `/api/v1/auth/session`. */
  readonly initialAuthenticated?: boolean | null;
  /** Trạng thái phân quyền CTA xác định trên server; `null` để kiểm tra qua `/api/v1/auth/session`. */
  readonly initialViewerState?: ViewerCtaState | null;
  /** Dữ liệu truyền sẵn cho kiểm thử hoặc SSR; nếu bỏ trống sẽ gọi API-17 ở client. */
  readonly initialCompetition?: CompetitionDetailData | null;
  /** Trạng thái lỗi khởi tạo cho kiểm thử (ví dụ `"not-found"`). */
  readonly initialStatus?: "not-found" | "error";
  /** Giờ máy chủ (ms) tại lúc nhận `initialCompetition`; dùng tính `serverOffsetMs` đúng 1 lần. */
  readonly referenceNowMs?: number;
}

function resolveInitialViewerState(
  initialViewerState: ViewerCtaState | null | undefined,
  initialAuthenticated: boolean | null | undefined,
): { readonly resolved: ViewerCtaState; readonly shouldFetch: boolean } {
  if (initialViewerState !== undefined && initialViewerState !== null) {
    return { resolved: initialViewerState, shouldFetch: false };
  }
  if (initialAuthenticated === true) {
    return { resolved: "eligible-student", shouldFetch: false };
  }
  if (initialAuthenticated === false) {
    return { resolved: "guest", shouldFetch: false };
  }
  return { resolved: "guest", shouldFetch: true };
}

function resolveIneligibleCtaReason(viewerState: ViewerCtaState): string | null {
  if (viewerState === "suspended") {
    return "Tài khoản đang bị đình chỉ nên không thể đăng ký tham gia cuộc thi.";
  }
  if (viewerState === "ineligible-role") {
    return "Chỉ tài khoản sinh viên mới có thể đăng ký đội hoặc tham gia Phiên ghép đội.";
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function CompetitionDetailView({
  slug,
  initialAuthenticated = null,
  initialViewerState = null,
  initialCompetition,
  initialStatus,
  referenceNowMs,
}: CompetitionDetailViewProps) {
  const [loadState, setLoadState] = useState<LoadState>(() => {
    if (initialStatus === "not-found") return { kind: "not-found" };
    if (initialStatus === "error") {
      return {
        kind: "error",
        message: "Không tải được thông tin cuộc thi.",
        hint: "Vui lòng tải lại trang hoặc thử lại sau.",
      };
    }
    if (initialCompetition !== undefined && initialCompetition !== null) {
      return {
        kind: "ready",
        data: initialCompetition,
        serverOffsetMs: (referenceNowMs ?? Date.now()) - Date.now(),
      };
    }
    return { kind: "loading" };
  });

  const initialViewer = resolveInitialViewerState(initialViewerState, initialAuthenticated);
  const [attempt, setAttempt] = useState(0);
  const [viewerState, setViewerState] = useState<ViewerCtaState>(initialViewer.resolved);

  const retryFetch = useCallback(() => {
    setLoadState({ kind: "loading" });
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    if (initialCompetition !== undefined || initialStatus !== undefined) return;
    const controller = new AbortController();
    fetch(`/api/v1/competitions/${encodeURIComponent(slug)}`, {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 404) {
          setLoadState({ kind: "not-found" });
          return;
        }
        // Chốt độ lệch giờ máy chủ đúng 1 lần ngay khi nhận phản hồi (header `Date`).
        const serverOffsetMs = resolveServerOffsetMs(response.headers.get("date"), Date.now());
        const body: unknown = await response.json().catch(() => null);
        const detail = response.ok ? parseCompetitionDetail(body) : null;
        if (detail === null) {
          const message =
            isRecord(body) && typeof body.message === "string"
              ? body.message
              : "Không tải được thông tin cuộc thi.";
          const hint =
            isRecord(body) && typeof body.hint === "string"
              ? body.hint
              : "Kiểm tra kết nối mạng rồi thử lại.";
          const correlationId =
            isRecord(body) && typeof body.correlationId === "string"
              ? body.correlationId
              : undefined;
          setLoadState({ kind: "error", message, hint, correlationId });
          return;
        }
        setLoadState({ kind: "ready", data: detail, serverOffsetMs });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setLoadState({
          kind: "error",
          message: "Không kết nối được tới máy chủ.",
          hint: "Kiểm tra kết nối mạng rồi thử lại.",
        });
      });
    return () => controller.abort();
  }, [attempt, initialCompetition, initialStatus, slug]);

  useEffect(() => {
    if (!initialViewer.shouldFetch) return;
    const controller = new AbortController();
    fetch("/api/v1/auth/session", {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status !== 200) {
          setViewerState("guest");
          return;
        }
        const body: unknown = await res.json().catch(() => null);
        if (!isRecord(body)) {
          setViewerState("guest");
          return;
        }
        const suspended =
          body.accountStatus === "SUSPENDED" || body.sessionScope === "SUSPENDED_APPEAL_ONLY";
        if (suspended) {
          setViewerState("suspended");
          return;
        }
        const systemRole = isRecord(body.roles) ? body.roles.system : undefined;
        setViewerState(systemRole === "STUDENT" ? "eligible-student" : "ineligible-role");
      })
      .catch(() => {
        setViewerState("guest");
      });
    return () => controller.abort();
  }, [initialViewer.shouldFetch]);

  if (loadState.kind === "loading") {
    return <CompetitionDetailSkeleton />;
  }

  if (loadState.kind === "not-found") {
    return (
      <NotFoundState
        headingLevel={1}
        title="Không tìm thấy nội dung"
        description="Cuộc thi không tồn tại, đã bị gỡ hoặc bạn không có quyền xem bản nháp."
        backHref="/competitions"
        backLabel="Quay lại danh sách cuộc thi"
      />
    );
  }

  if (loadState.kind === "error") {
    return (
      <div className="flex flex-col gap-5">
        <Link
          href="/competitions"
          className="inline-flex min-h-touch w-fit items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          <span aria-hidden="true">←</span>
          <span>Quay lại danh sách cuộc thi</span>
        </Link>
        <ErrorAlert
          title="Không tải được chi tiết cuộc thi"
          message={loadState.message}
          hint={loadState.hint}
          correlationId={loadState.correlationId}
          onRetry={retryFetch}
        />
      </div>
    );
  }

  return (
    <CompetitionDetailContent
      competition={loadState.data}
      serverOffsetMs={loadState.serverOffsetMs}
      viewerState={viewerState}
    />
  );
}

interface CompetitionDetailContentProps {
  readonly competition: CompetitionDetailData;
  readonly serverOffsetMs: number;
  readonly viewerState: ViewerCtaState;
}

/** Số giây còn lại tới `deadlineMs` theo giờ máy chủ; `null` nếu mốc hạn không hợp lệ. */
function useRemainingSeconds(deadlineMs: number | null, serverOffsetMs: number): number | null {
  const [remaining, setRemaining] = useState<number | null>(() =>
    deadlineMs === null
      ? null
      : computeRemainingSeconds({ deadlineMs, serverOffsetMs, clientNowMs: Date.now() }),
  );

  useEffect(() => {
    if (deadlineMs === null) return undefined;
    return startDeadlineCountdown({
      deadlineMs,
      serverOffsetMs,
      onTick: (next) => setRemaining((prev) => (prev === next ? prev : next)),
    });
  }, [deadlineMs, serverOffsetMs]);

  return remaining;
}

function CompetitionDetailContent({
  competition,
  serverOffsetMs,
  viewerState,
}: CompetitionDetailContentProps) {
  const rulesContentId = useId();
  const registrationReasonId = useId();
  const registrationReasonRef = useRef<HTMLParagraphElement | null>(null);
  const roundsScrollRef = useRef<HTMLDivElement | null>(null);
  const wasLoginDialogVisibleRef = useRef(false);
  const [isRulesExpanded, setIsRulesExpanded] = useState(false);
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [loginIntent, setLoginIntent] = useState<GuestActionIntent>("team");
  const [roundsOverflow, setRoundsOverflow] = useState(false);

  const parsedDeadlineMs = Date.parse(competition.registrationDeadline);
  const remainingSeconds = useRemainingSeconds(
    Number.isFinite(parsedDeadlineMs) ? parsedDeadlineMs : null,
    serverOffsetMs,
  );
  const rawDeadlineSummary = summarizeRegistrationDeadline(
    competition.registrationDeadline,
    remainingSeconds,
  );
  const availability = resolveRegistrationAvailability(competition.status, remainingSeconds);
  const deadlineSummary =
    !availability.open && competition.status !== "PUBLISHED"
      ? {
          tone: "expired" as const,
          icon: "lock" as const,
          badgeLabel: availability.shortReason,
          text: "",
          spokenText: `Hạn đăng ký: ${formatVietnamDateTimeGmt7(competition.registrationDeadline)}. ${availability.shortReason}.`,
          milestoneKey: "closed",
          milestoneAnnouncement: "",
        }
      : rawDeadlineSummary;
  const ineligibleReason = resolveIneligibleCtaReason(viewerState);
  const ctaDisabled = !availability.open || ineligibleReason !== null;
  const ctaDisabledReason = !availability.open ? availability.explanation : ineligibleReason;
  const rulesFileUrl = isSafeRulesFileUrl(competition.rulesFileUrl, competition.slug)
    ? competition.rulesFileUrl
    : null;
  const orderedRounds = [...competition.rounds].sort((a, b) => a.seq - b.seq);
  const orderedCriteria = [...competition.rubricCriteria].sort(
    (a, b) => a.displayOrder - b.displayOrder || a.tieBreakPriority - b.tieBreakPriority,
  );
  const loginHref = buildCompetitionLoginUrl(competition.slug) as Route;

  const isLoginDialogVisible = loginDialogOpen && availability.open;

  useEffect(() => {
    if (wasLoginDialogVisibleRef.current && !isLoginDialogVisible && !availability.open) {
      registrationReasonRef.current?.focus();
    }
    wasLoginDialogVisibleRef.current = isLoginDialogVisible;
  }, [availability.open, isLoginDialogVisible]);

  useEffect(() => {
    const container = roundsScrollRef.current;
    if (container === null || orderedRounds.length === 0) {
      setRoundsOverflow(false);
      return;
    }
    const updateOverflow = () => {
      setRoundsOverflow(container.scrollWidth > container.clientWidth + 1);
    };
    updateOverflow();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateOverflow);
      return () => window.removeEventListener("resize", updateOverflow);
    }
    const observer = new ResizeObserver(updateOverflow);
    observer.observe(container);
    return () => observer.disconnect();
  }, [orderedRounds.length]);

  function openLoginPrompt(intent: GuestActionIntent) {
    setLoginIntent(intent);
    setLoginDialogOpen(true);
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <nav aria-label="Đường dẫn quay lại">
        <Link
          href="/competitions"
          className="inline-flex min-h-touch w-fit items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          <span aria-hidden="true">←</span>
          <span>Danh sách cuộc thi</span>
        </Link>
      </nav>

      {/* Đầu trang cuộc thi & 2 nút CTA đăng ký */}
      <header className="flex flex-col gap-5 rounded-xl bg-hero px-5 py-6 sm:px-8 sm:py-7 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              status={competition.status}
              label={formatCompetitionStatusLabel(competition.status)}
            />
            <span className="inline-flex items-center rounded-sm bg-surface px-2.5 py-0.5 text-xs font-medium text-muted">
              {formatCompetitionTemplate(competition.template)}
            </span>
            {competition.field !== null && competition.field.trim() !== "" && (
              <span className="inline-flex max-w-full items-center rounded-sm bg-primary-subtle px-2.5 py-0.5 text-xs font-medium text-primary-hover [overflow-wrap:anywhere]">
                {competition.field}
              </span>
            )}
          </div>
          <h1 className="text-2xl font-semibold text-text [overflow-wrap:anywhere] sm:text-3xl">
            {competition.title}
          </h1>
          <p className="text-sm text-muted [overflow-wrap:anywhere] sm:text-base">
            Đơn vị tổ chức:{" "}
            <span className="font-medium text-text">{competition.organizerUnit.name}</span> ·{" "}
            {competition.organizerUnit.university.name} ({competition.organizerUnit.university.code}
            )
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-2 lg:shrink-0 lg:items-end">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {ctaDisabled ? (
              <>
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  aria-describedby={registrationReasonId}
                  className={cx(actionStyles("cta"), disabledStyles, "w-full sm:w-auto")}
                >
                  Đã có đội
                </button>
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  aria-describedby={registrationReasonId}
                  className={cx(actionStyles("primary"), disabledStyles, "w-full sm:w-auto")}
                >
                  Đăng ký ghép đội
                </button>
              </>
            ) : viewerState === "eligible-student" ? (
              <>
                <Link
                  href={buildHasTeamHref(competition.id)}
                  className={cx(actionStyles("cta"), "w-full sm:w-auto")}
                >
                  Đã có đội
                </Link>
                <Link
                  href={buildDropRegisterHref(competition.id)}
                  className={cx(actionStyles("primary"), "w-full sm:w-auto")}
                >
                  Đăng ký ghép đội
                </Link>
              </>
            ) : (
              <>
                <Button
                  variant="cta"
                  className="w-full sm:w-auto"
                  onClick={() => openLoginPrompt("team")}
                >
                  Đã có đội
                </Button>
                <Button
                  variant="primary"
                  className="w-full sm:w-auto"
                  onClick={() => openLoginPrompt("drop")}
                >
                  Đăng ký ghép đội
                </Button>
              </>
            )}
          </div>
          {ctaDisabled && ctaDisabledReason !== null && (
            <p
              id={registrationReasonId}
              ref={registrationReasonRef}
              tabIndex={-1}
              data-testid="registration-note"
              className="text-sm text-muted focus:outline-none lg:text-right"
            >
              {ctaDisabledReason}
            </p>
          )}
        </div>
      </header>

      {/* Khối 1: Bảng tóm lược 4 hạng mục */}
      <section aria-labelledby="summary-heading">
        <h2 id="summary-heading" className="sr-only">
          Tóm lược 4 hạng mục cuộc thi
        </h2>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* 1. Hạn đăng ký */}
          <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-sm">
            <dt className="flex items-center justify-between gap-2 text-sm font-medium text-muted">
              <span className="inline-flex items-center gap-1.5">
                <Icon
                  name={deadlineSummary.icon}
                  className={DEADLINE_ICON_TONE_CLASSES[deadlineSummary.tone]}
                />
                <span>Hạn đăng ký</span>
              </span>
              <span
                className={cx(
                  "inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium",
                  DEADLINE_BADGE_TONE_CLASSES[deadlineSummary.tone],
                )}
              >
                {deadlineSummary.badgeLabel}
              </span>
            </dt>
            <dd className="flex flex-col gap-1">
              <time
                dateTime={competition.registrationDeadline}
                className="text-base font-semibold text-text"
              >
                {formatVietnamDateTimeGmt7(competition.registrationDeadline)}
              </time>
              <span
                data-testid="deadline-countdown"
                data-tone={deadlineSummary.tone}
                data-remaining-seconds={remainingSeconds ?? undefined}
                aria-hidden="true"
                className={cx(
                  "text-xs font-medium text-muted",
                  deadlineSummary.tone === "expired" && "hidden",
                )}
              >
                {deadlineSummary.tone === "expired" ? null : deadlineSummary.text}
              </span>
              <span className="sr-only">{deadlineSummary.spokenText}</span>
              {/* Chỉ thông báo theo mốc (mỗi giờ/phút/30s/10s/hết hạn), không đọc mỗi giây. */}
              <span
                className="sr-only"
                aria-live="polite"
                aria-atomic="true"
                data-milestone={deadlineSummary.milestoneKey}
              >
                {deadlineSummary.milestoneAnnouncement}
              </span>
            </dd>
          </div>

          {/* 2. Quy mô đội */}
          <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-sm">
            <dt className="inline-flex items-center gap-1.5 text-sm font-medium text-muted">
              <Icon name="info" className="text-primary" />
              <span>Quy mô đội</span>
            </dt>
            <dd className="flex flex-col gap-1">
              <span className="text-base font-semibold text-text">
                {formatTeamSizeRange(
                  competition.interSchoolRequirement.minTeamSize,
                  competition.interSchoolRequirement.maxTeamSize,
                )}
              </span>
              <span className="text-xs text-muted">Áp dụng khi chốt đội hợp lệ</span>
            </dd>
          </div>

          {/* 3. Yêu cầu liên trường */}
          <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-sm">
            <dt className="inline-flex items-center gap-1.5 text-sm font-medium text-muted">
              <Icon name="check" className="text-success" />
              <span>Yêu cầu liên trường</span>
            </dt>
            <dd className="flex flex-col gap-1">
              <span className="text-base font-semibold text-text">
                {formatInterSchoolRule(competition.interSchoolRequirement.minUniversities)}
              </span>
              <span className="text-xs text-muted">Theo quy định liên trường ĐHĐN</span>
            </dd>
          </div>

          {/* 4. Lĩnh vực / Đơn vị tổ chức */}
          <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-sm">
            <dt className="inline-flex items-center gap-1.5 text-sm font-medium text-muted">
              <Icon name="calendar" className="text-primary" />
              <span>Lĩnh vực &amp; Đơn vị tổ chức</span>
            </dt>
            <dd className="flex min-w-0 flex-col gap-1 [overflow-wrap:anywhere]">
              <span className="text-base font-semibold text-text">
                {competition.field ?? "Đa lĩnh vực"}
              </span>
              <span className="text-xs text-muted">
                {formatOrganizerUnitType(competition.organizerUnit.unitType)} ·{" "}
                {competition.organizerUnit.name}
              </span>
            </dd>
          </div>
        </dl>
      </section>

      {/* Khối 2: Dòng thời gian vòng thi ngang */}
      <section aria-labelledby="rounds-heading" className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
          <h2 id="rounds-heading" className="text-xl font-semibold text-text">
            Dòng thời gian vòng thi
          </h2>
          {orderedRounds.length > 0 && roundsOverflow && (
            <span className="text-xs text-muted">Vuốt ngang để xem các vòng</span>
          )}
        </div>

        {orderedRounds.length === 0 ? (
          <div className="flex items-center gap-3 rounded-lg border border-dashed border-border bg-surface px-4 py-3 text-sm text-muted">
            <Icon name="calendar" className="shrink-0 text-primary" />
            <p>
              <span className="font-medium text-text">Chưa có lịch vòng thi.</span> Ban Tổ Chức chưa
              công bố chi tiết các vòng thi cho cuộc thi này.
            </p>
          </div>
        ) : (
          <div
            ref={roundsScrollRef}
            role="region"
            aria-label="Dòng thời gian các vòng thi"
            tabIndex={0}
            className="w-full snap-x snap-mandatory overflow-x-auto pb-2 scroll-smooth"
          >
            <ol className="flex w-max min-w-full gap-4">
              {orderedRounds.map((round) => (
                <li
                  key={round.id}
                  className="flex w-64 shrink-0 snap-start flex-col gap-2.5 rounded-lg border border-border bg-surface p-4 shadow-sm sm:w-auto sm:min-w-72 sm:flex-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                      Vòng {round.seq}
                    </span>
                    <StatusBadge
                      status={resolveRoundBadgeStatus(round.status)}
                      label={formatRoundStatusLabel(round.status)}
                    />
                  </div>
                  <h3 className="text-base font-semibold text-text [overflow-wrap:anywhere]">
                    {round.name}
                  </h3>
                  <dl className="mt-auto flex flex-col gap-1.5 border-t border-border pt-2.5 text-xs text-muted">
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between sm:gap-2">
                      <dt>Mở vòng:</dt>
                      <dd className="font-medium text-text">
                        {formatVietnamDateTimeGmt7(round.opensAt)}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between sm:gap-2">
                      <dt>Hạn nộp:</dt>
                      <dd className="font-medium text-text">
                        {formatVietnamDateTimeGmt7(round.submissionDeadline)}
                      </dd>
                    </div>
                    {round.mentoringEnabled && (
                      <div className="flex justify-between gap-2">
                        <dt>Cố vấn:</dt>
                        <dd className="font-medium text-primary-hover">
                          {round.mentorSessionsPerTeam !== null
                            ? `${round.mentorSessionsPerTeam} buổi/đội`
                            : "Có hỗ trợ"}
                        </dd>
                      </div>
                    )}
                  </dl>
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>

      {/* Khối 3 & Khối 4: Thể lệ PDF thu gọn + Lịch Phiên ghép đội */}
      <div className="flex min-w-0 flex-col gap-6">
        {/* Khối 3: Thể lệ PDF thu gọn */}
        <section
          aria-labelledby="rules-heading"
          className="flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
        >
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 id="rules-heading" className="text-xl font-semibold text-text">
                Thể lệ &amp; Tiêu chí
              </h2>
              {competition.councilRequired && (
                <p className="mb-3">
                  Ở mỗi vòng, Hội đồng xét chọn theo điểm và tiêu chí đã công bố. Hội đồng có thể
                  chọn đội xếp sau thay đội xếp trước nếu ghi rõ lý do. Trưởng BGK xác nhận trước
                  khi BTC công bố.
                </p>
              )}
              {rulesFileUrl === null && (
                <p className="text-sm text-muted">Chưa có tệp thể lệ PDF.</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {rulesFileUrl !== null && (
                <a
                  href={rulesFileUrl}
                  download={buildRulesDownloadFilename(competition.slug)}
                  className={actionStyles("secondary")}
                >
                  Tải thể lệ PDF
                </a>
              )}
              <Button
                variant="secondary"
                aria-expanded={isRulesExpanded}
                aria-controls={rulesContentId}
                onClick={() => setIsRulesExpanded((prev) => !prev)}
              >
                {isRulesExpanded ? "Thu gọn" : "Mở rộng"}
              </Button>
            </div>
          </div>

          <p className="text-sm text-muted">
            {isRulesExpanded
              ? "Thông tin điều kiện dự thi, cơ cấu giải thưởng và tiêu chí chấm điểm chính thức."
              : "Nội dung thể lệ được thu gọn. Bấm Mở rộng để xem điều kiện dự thi, giải thưởng và tiêu chí chấm."}
          </p>

          <div
            id={rulesContentId}
            hidden={!isRulesExpanded}
            className={cx(
              "min-w-0 flex-col gap-4 border-t border-border pt-4",
              isRulesExpanded ? "flex" : "hidden",
            )}
          >
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-text">Đối tượng &amp; Điều kiện dự thi</h3>
              <p className="mt-1 whitespace-pre-line text-sm text-muted [overflow-wrap:anywhere]">
                {competition.eligibilitySummary ??
                  "Sinh viên các trường thành viên thuộc Đại học Đà Nẵng đáp ứng quy mô đội và điều kiện liên trường."}
              </p>
            </div>

            {competition.prizeStructure !== null && competition.prizeStructure.trim() !== "" && (
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-text">Cơ cấu giải thưởng</h3>
                <p className="mt-1 whitespace-pre-line text-sm text-muted [overflow-wrap:anywhere]">
                  {competition.prizeStructure}
                </p>
              </div>
            )}

            {orderedCriteria.length > 0 && (
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-text">Tiêu chí chấm điểm</h3>
                <ol className="mt-2 flex min-w-0 flex-col gap-2">
                  {orderedCriteria.map((criterion) => (
                    <li
                      key={criterion.id}
                      className="min-w-0 rounded-md bg-surface-sunken px-3 py-2 text-sm [overflow-wrap:anywhere]"
                    >
                      <span className="font-medium text-text">{criterion.name}</span>
                      {criterion.description !== null && criterion.description.trim() !== "" && (
                        <p className="mt-0.5 text-xs text-muted">{criterion.description}</p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </section>

        {/* Khối 4: Lịch Phiên ghép đội */}
        <section
          aria-labelledby="drop-sessions-heading"
          className="flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="drop-sessions-heading" className="text-xl font-semibold text-text">
              Lịch Phiên ghép đội
            </h2>
            <span className="text-xs text-muted">Giờ Việt Nam (GMT+7)</span>
          </div>

          {competition.dropSessions.length === 0 ? (
            <EmptyState
              title="Chưa có phiên ghép đội sắp tới"
              description={
                availability.open
                  ? "Hiện chưa có lịch Phiên ghép đội mới. Bạn có thể tự lập đội nếu đã có đủ thành viên hoặc quay lại kiểm tra sau."
                  : "Hiện chưa có lịch Phiên ghép đội mới."
              }
              icon="chat"
              headingLevel={3}
              className="border-dashed shadow-none"
            />
          ) : (
            <ul className="flex flex-col gap-3">
              {competition.dropSessions.map((session) => (
                <li
                  key={session.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface-page px-4 py-3"
                >
                  <div className="flex flex-col gap-0.5">
                    <time dateTime={session.startsAt} className="text-sm font-semibold text-text">
                      {formatVietnamDateTimeGmt7(session.startsAt)}
                    </time>
                    <span className="text-xs text-muted">
                      {session.batch === 0
                        ? "Phiên chính thức"
                        : `Phiên bổ sung đợt ${session.batch}`}
                    </span>
                  </div>
                  <StatusBadge
                    status={resolveDropSessionBadgeStatus(session.status)}
                    label={formatDropSessionStatusLabel(session.status)}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Hộp thoại mời đăng nhập cho Khách (UF-01) */}
      <Dialog
        open={isLoginDialogVisible}
        onClose={() => setLoginDialogOpen(false)}
        title="Đăng nhập để tiếp tục"
        description={
          loginIntent === "team"
            ? "Bạn cần đăng nhập tài khoản sinh viên để tạo hoặc quản lý đội dự thi."
            : "Bạn cần đăng nhập tài khoản sinh viên để đăng ký tham gia Phiên ghép đội."
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setLoginDialogOpen(false)}>
              Để sau
            </Button>
            <Link href={loginHref} className={actionStyles("cta")}>
              Đăng nhập ngay
            </Link>
          </>
        }
      >
        <p className="text-sm text-muted [overflow-wrap:anywhere]">
          Sau khi đăng nhập và hoàn tất chấp thuận điều khoản, hệ thống sẽ đưa bạn quay lại ngay
          trang cuộc thi <span className="font-medium text-text">{competition.title}</span>.
        </p>
      </Dialog>
    </div>
  );
}
