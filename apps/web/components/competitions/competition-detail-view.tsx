"use client";
// Màn hình Chi tiết cuộc thi (SC-02, T-042, G02) — bố cục editorial phẳng full-bleed 2 cột:
// Banner bìa riêng (BTC thiết kế) + nhận diện trường, Cột trái gồm: (1) Bục giải thưởng (Nhất cao hơn Nhì/Ba +
// Giải Tiềm năng/Triển vọng), (2) Lộ trình giai đoạn nối mạch phẳng (không dùng ô nhựa), (3) Yêu cầu cuộc thi
// (linh hoạt liên trường) + Thẻ đính kèm PDF, (4) Tiêu chí chấm & chi tiết thể lệ thu gọn, (5) Lịch Phiên ghép đội.
// Cột phải dính: Hạn đăng ký đếm ngược, 2 nút CTA, sao chép liên kết, lối tắt PDF / xem kết quả công bố.
import type { Route } from "next";
import Image from "next/image";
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
import { CompetitionHero } from "./competition-hero";
import { DropSchedule } from "./drop-schedule";
import { OrganizerLogo } from "./organizer-logo";
import { PrizeSection } from "./prize-section";
import { resolveServerOffsetMs, startDeadlineCountdown } from "./detail-countdown";
import { CouncilSelectionNote } from "./council-selection-note";
import {
  buildCompetitionLoginUrl,
  buildDropRegisterHref,
  buildHasTeamHref,
  buildRulesDownloadFilename,
  formatCompetitionStatusLabel,
  formatCompetitionTemplate,
  formatInterSchoolDescription,
  formatInterSchoolRule,
  formatOrganizerUnitType,
  formatRoundStatusLabel,
  formatTeamSizeRange,
  formatVietnamDateTimeGmt7,
  isSafeRulesFileUrl,
  parseCompetitionDetail,
  parseEligibilityItems,
  parsePrizeStructure,
  resolveCompetitionBannerUrl,
  resolveRegistrationAvailability,
  resolveRoundBadgeStatus,
  summarizeRegistrationDeadline,
  type CompetitionDetailData,
} from "./detail-view-models";
import { competitionSurface } from "@/lib/competition-color";
import { isRecord } from "@/lib/is-record";
import { supportReference } from "@/lib/support-reference";

import { RecruitingTeams, RecruitmentVersusDropNote } from "@/components/teams/recruiting-teams";

import { CompetitionDetailSkeleton } from "./competition-detail-skeleton";
import { CompetitionRecruitingAside } from "./competition-recruiting-aside";

const EDITORIAL_CANVAS =
  "flex min-w-0 flex-col gap-4 sm:gap-6 xl:-mt-8 xl:-mb-8 xl:min-h-[calc(100dvh-4rem)] xl:bg-surface xl:pt-8 xl:pb-8 xl:shadow-[0_0_0_100vmax_var(--color-surface)] xl:[clip-path:inset(0_-100vmax)]";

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

type GuestActionIntent = "team" | "drop" | "recruit";

export type ViewerCtaState = "guest" | "eligible-student" | "suspended" | "ineligible-role";

export interface CompetitionDetailViewProps {
  readonly slug: string;
  /** `true` nếu phiên đã xác thực là sinh viên hợp lệ; `null` để kiểm tra qua `/api/v1/auth/session`. */
  readonly initialAuthenticated?: boolean | null;
  /** Trạng thái phân quyền CTA xác định trên server; `null` để kiểm tra qua `/api/v1/auth/session`. */
  readonly initialViewerState?: ViewerCtaState | null;
  /** Cuộc thi người xem đã có đội; dùng để ẩn nút gửi đơn vào đội khác. */
  readonly joinedCompetitionIds?: readonly string[];
  /** Số tin tuyển thành viên đang mở do server đếm sẵn (tránh Khách gọi API-183 gây 401). */
  readonly initialOpenRecruitingCount?: number;
  /** Dữ liệu máy chủ đọc sẵn để hiện ngay (T-504); client vẫn gọi API-17 một lần để lấy bản mới nhất. */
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

function TrophyGlyph({ className }: { readonly className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
      <path d="M7 6H4v2a3 3 0 0 0 3 3" />
      <path d="M17 6h3v2a3 3 0 0 1-3 3" />
      <path d="M12 14v4" />
      <path d="M8 20h8" />
    </svg>
  );
}

function PdfGlyph({ className }: { readonly className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
      <path d="M14 2v6h6" />
      <path d="M8 15h8" />
      <path d="M8 18h5" />
    </svg>
  );
}

function ShareGlyph({ className }: { readonly className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

export function CompetitionDetailView({
  slug,
  initialAuthenticated = null,
  initialViewerState = null,
  joinedCompetitionIds,
  initialOpenRecruitingCount,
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
    if (initialStatus !== undefined) return;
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
          const correlationId = supportReference(body, response.status);
          setLoadState({ kind: "error", message, hint, correlationId });
          return;
        }
        setLoadState({ kind: "ready", data: detail, serverOffsetMs });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        // Mất mạng khi đang có nội dung thì giữ nội dung đó thay vì đổi cả trang thành thông báo lỗi.
        setLoadState((prev) =>
          prev.kind === "ready"
            ? prev
            : {
                kind: "error",
                message: "Không kết nối được tới máy chủ.",
                hint: "Kiểm tra kết nối mạng rồi thử lại.",
              },
        );
      });
    return () => controller.abort();
  }, [attempt, initialStatus, slug]);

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
      <div className={EDITORIAL_CANVAS}>
        <NotFoundState
          headingLevel={1}
          title="Không tìm thấy nội dung"
          description="Cuộc thi không tồn tại, đã bị gỡ hoặc bạn không có quyền xem bản nháp."
          backHref="/competitions"
          backLabel="Quay lại danh sách cuộc thi"
        />
      </div>
    );
  }

  if (loadState.kind === "error") {
    return (
      <div className={EDITORIAL_CANVAS}>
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
      joinedCompetitionIds={joinedCompetitionIds}
      initialOpenRecruitingCount={initialOpenRecruitingCount}
    />
  );
}

interface CompetitionDetailContentProps {
  readonly competition: CompetitionDetailData;
  readonly serverOffsetMs: number;
  readonly viewerState: ViewerCtaState;
  readonly joinedCompetitionIds?: readonly string[];
  readonly initialOpenRecruitingCount?: number;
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
  joinedCompetitionIds,
  initialOpenRecruitingCount,
}: CompetitionDetailContentProps) {
  const rulesContentId = useId();
  const registrationReasonId = useId();
  const registrationReasonRef = useRef<HTMLParagraphElement | null>(null);
  const roundsScrollRef = useRef<HTMLDivElement | null>(null);
  const wasLoginDialogVisibleRef = useRef(false);
  const [isRulesExpanded, setIsRulesExpanded] = useState(false);
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [loginIntent, setLoginIntent] = useState<GuestActionIntent>("team");
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const parsedDeadlineMs = Date.parse(competition.registrationDeadline);
  const [openedAtMs] = useState(() => Date.now() + serverOffsetMs);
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
  const rulesFilename = buildRulesDownloadFilename(competition.slug);
  const bannerUrl = resolveCompetitionBannerUrl(competition);
  const ownSurface = competitionSurface(competition.id, competition.appearance?.themeColor);
  const parsedPrizes = parsePrizeStructure(competition.prizeStructure);
  const eligibilityItems = parseEligibilityItems(competition.eligibilitySummary);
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
    if (copyFeedback === null) return undefined;
    const timer = window.setTimeout(() => setCopyFeedback(null), 2500);
    return () => window.clearTimeout(timer);
  }, [copyFeedback]);

  function openLoginPrompt(intent: GuestActionIntent) {
    setLoginIntent(intent);
    setLoginDialogOpen(true);
  }

  async function handleCopyShareLink() {
    try {
      const shareUrl = window.location.href;
      await navigator.clipboard.writeText(shareUrl);
      setCopyFeedback("Đã sao chép đường dẫn cuộc thi.");
    } catch {
      setCopyFeedback("Không sao chép được tự động, hãy chép đường dẫn trên thanh địa chỉ.");
    }
  }

  const fallbackEligibility =
    competition.interSchoolRequirement.minUniversities <= 1
      ? "Sinh viên các trường thành viên thuộc Đại học Đà Nẵng đáp ứng quy mô đội (không bắt buộc liên trường)."
      : `Sinh viên các trường thành viên thuộc Đại học Đà Nẵng đáp ứng quy mô đội và tối thiểu ${competition.interSchoolRequirement.minUniversities} trường.`;

  return (
    <div className={EDITORIAL_CANVAS}>
      <nav aria-label="Đường dẫn quay lại">
        <Link
          href="/competitions"
          className="inline-flex min-h-touch w-fit items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          <span aria-hidden="true">←</span>
          <span>Danh sách cuộc thi</span>
        </Link>
      </nav>

      <CompetitionHero
        id={competition.id}
        title={competition.title}
        slug={competition.slug}
        appearance={competition.appearance}
        cover={
          bannerUrl === null ? null : (
            <div className="relative h-36 w-full sm:h-44 lg:h-52">
              <Image
                src={bannerUrl}
                alt={`Ảnh bìa cuộc thi ${competition.title}`}
                fill
                priority
                unoptimized={bannerUrl.startsWith("/api/")}
                sizes="(max-width: 1232px) 100vw, 1200px"
                className="object-cover object-center"
              />
            </div>
          )
        }
      >
        <div className="flex min-w-0 items-center gap-2.5 text-sm sm:text-base">
          <OrganizerLogo
            logoUrl={competition.organizerUnit.logoUrl}
            universityCode={competition.organizerUnit.university.code}
            size="hero"
          />
          <p className="min-w-0 [overflow-wrap:anywhere]">
            <span className="font-semibold">{competition.organizerUnit.name}</span> ·{" "}
            {competition.organizerUnit.university.name}
          </p>
        </div>

        <h1 className="text-2xl leading-tight font-bold text-balance [overflow-wrap:anywhere] sm:text-3xl lg:text-4xl">
          {competition.title}
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            status={competition.status}
            label={formatCompetitionStatusLabel(competition.status)}
          />
          <span className="inline-flex items-center rounded-sm border border-current px-2.5 py-0.5 text-sm font-medium">
            {formatCompetitionTemplate(competition.template)}
          </span>
          {competition.field !== null && competition.field.trim() !== "" && (
            <span className="inline-flex max-w-full items-center rounded-sm border border-current px-2.5 py-0.5 text-sm font-medium [overflow-wrap:anywhere]">
              {competition.field}
            </span>
          )}
        </div>
      </CompetitionHero>

      {/* Bố cục editorial phẳng 2 cột: Cột nội dung chính + Cột hành động sticky bên phải */}
      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_312px] lg:items-start lg:gap-8">
        {/* Cột nội dung chính */}
        <div className="flex min-w-0 flex-col gap-6">
          {/* 1. Cơ cấu giải thưởng — đặt lên đầu, bục Giải Nhất cao hơn 2 giải còn lại */}
          {competition.prizeStructure !== null && competition.prizeStructure.trim() !== "" && (
            <PrizeSection
              prizes={parsedPrizes}
              competitionId={competition.id}
              appearance={competition.appearance}
            />
          )}

          {/* 2. Các giai đoạn thi — Connected Stepper phẳng (KHÔNG dùng ô nhựa) */}
          <section
            aria-labelledby="rounds-heading"
            className={cx(
              "flex min-w-0 flex-col gap-3.5",
              competition.prizeStructure !== null &&
                competition.prizeStructure.trim() !== "" &&
                "border-t border-border pt-5",
            )}
          >
            <div className="flex flex-col gap-0.5">
              <h2 id="rounds-heading" className="text-xl font-bold text-text">
                Các giai đoạn thi
              </h2>
              <p className="text-sm text-muted">
                Lộ trình các vòng và mốc thời gian nộp bài theo giờ Việt Nam (GMT+7).
              </p>
            </div>

            {orderedRounds.length === 0 ? (
              <div className="flex items-center gap-3 border-l-2 border-border-control pl-4 py-1 text-sm text-muted">
                <Icon name="calendar" className="shrink-0 text-primary" />
                <p>
                  <span className="font-medium text-text">Chưa có lịch vòng thi.</span> Ban tổ chức
                  chưa công bố chi tiết các vòng thi cho cuộc thi này.
                </p>
              </div>
            ) : (
              <div
                ref={roundsScrollRef}
                role="region"
                aria-label="Dòng thời gian các vòng thi"
                tabIndex={0}
                className="w-full overflow-x-auto pb-1"
              >
                <ol
                  className={cx(
                    "relative flex flex-col md:flex-row md:items-start",
                    orderedRounds.length > 3 ? "md:w-max md:min-w-full" : "w-full",
                  )}
                >
                  {orderedRounds.map((round, index) => {
                    const isLast = index === orderedRounds.length - 1;
                    const isDone = round.status === "DONE";
                    const isActive = round.status === "OPEN" || round.status === "JUDGING";
                    const seqText = String(round.seq).padStart(2, "0");

                    return (
                      <li
                        key={round.id}
                        className={cx(
                          "relative flex min-w-0 flex-1 gap-3.5 pb-4 last:pb-0 md:flex-col md:gap-2.5 md:pb-0 md:pr-5 md:last:pr-0",
                          orderedRounds.length > 3 && "md:w-56 md:flex-none",
                        )}
                      >
                        {/* Thanh nối ngang (desktop) */}
                        {!isLast && (
                          <span
                            aria-hidden="true"
                            className={cx(
                              "absolute top-4 left-8 right-0 hidden h-[2px] md:block",
                              isDone ? "bg-success" : "bg-border",
                            )}
                          />
                        )}
                        {/* Thanh nối dọc (mobile) */}
                        {!isLast && (
                          <span
                            aria-hidden="true"
                            className={cx(
                              "absolute top-8 bottom-0 left-[15px] w-[2px] md:hidden",
                              isDone ? "bg-success" : "bg-border",
                            )}
                          />
                        )}

                        {/* Node mốc vòng */}
                        <span
                          aria-hidden="true"
                          className={cx(
                            "relative z-10 inline-flex size-8 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold",
                            isDone
                              ? "bg-success text-white"
                              : isActive
                                ? "ring-4 ring-primary/15"
                                : "border-2 border-border-control bg-surface text-muted",
                          )}
                          style={isActive ? ownSurface : undefined}
                        >
                          {isDone ? <Icon name="check" className="size-4" /> : seqText}
                        </span>

                        {/* Nội dung vòng đặt phẳng trên nền trắng */}
                        <div className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5 md:pt-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold uppercase tracking-wide text-muted">
                              Vòng {round.seq}
                            </span>
                            <StatusBadge
                              status={resolveRoundBadgeStatus(round.status)}
                              label={formatRoundStatusLabel(round.status)}
                            />
                          </div>

                          <h3 className="text-base font-semibold leading-snug text-text [overflow-wrap:anywhere]">
                            {round.name}
                          </h3>

                          <dl className="mt-1 flex flex-col gap-1 text-sm text-muted">
                            <div className="flex flex-wrap items-baseline gap-x-1.5">
                              <dt>Mở vòng:</dt>
                              <dd className="font-medium tabular-nums text-text">
                                {formatVietnamDateTimeGmt7(round.opensAt)}
                              </dd>
                            </div>
                            <div className="flex flex-wrap items-baseline gap-x-1.5">
                              <dt>Hạn nộp:</dt>
                              <dd className="font-medium tabular-nums text-text">
                                {formatVietnamDateTimeGmt7(round.submissionDeadline)}
                              </dd>
                            </div>
                          </dl>

                          {round.mentoringEnabled && (
                            <p className="mt-1 inline-flex w-fit items-center gap-1 rounded-sm bg-primary-subtle px-2 py-0.5 text-xs font-medium text-primary-hover">
                              Cố vấn:{" "}
                              {round.mentorSessionsPerTeam !== null
                                ? `${round.mentorSessionsPerTeam} buổi/đội`
                                : "Có hỗ trợ"}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </section>

          {/* 3. Yêu cầu cuộc thi & Tài liệu Thể lệ PDF */}
          <section
            aria-labelledby="requirements-heading"
            className="flex min-w-0 flex-col gap-3.5 border-t border-border pt-5"
          >
            <div className="min-w-0">
              <h2 id="requirements-heading" className="text-xl font-bold text-text">
                Yêu cầu cuộc thi
              </h2>
              <p className="mt-0.5 text-sm text-muted">
                Kiểm tra nhanh điều kiện đội thi và tải tệp thể lệ chính thức từ Ban tổ chức.
              </p>
            </div>

            <dl className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="min-w-0">
                <dt className="text-sm text-muted">Quy mô đội</dt>
                <dd className="mt-1 text-lg leading-tight font-bold text-text tabular-nums sm:text-xl">
                  {formatTeamSizeRange(
                    competition.interSchoolRequirement.minTeamSize,
                    competition.interSchoolRequirement.maxTeamSize,
                  )}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-sm text-muted">Liên trường</dt>
                <dd className="mt-1">
                  <span className="block text-base leading-tight font-bold text-text">
                    {formatInterSchoolRule(competition.interSchoolRequirement.minUniversities)}
                  </span>
                  <span className="mt-1 block text-sm text-muted">
                    {formatInterSchoolDescription(
                      competition.interSchoolRequirement.minUniversities,
                    )}
                  </span>
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-sm text-muted">Lĩnh vực</dt>
                <dd className="mt-1">
                  <span className="block text-base leading-tight font-bold text-text [overflow-wrap:anywhere]">
                    {competition.field ?? "Đa lĩnh vực"}
                  </span>
                  <span className="mt-1 block text-sm text-muted">
                    {formatOrganizerUnitType(competition.organizerUnit.unitType)}
                  </span>
                </dd>
              </div>
            </dl>

            {competition.contactEmail && (
              <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted">
                Liên hệ:
                <a
                  href={`mailto:${competition.contactEmail}`}
                  className="inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-4 [overflow-wrap:anywhere] hover:text-primary-hover md:min-h-target"
                >
                  {competition.contactEmail}
                </a>
              </p>
            )}

            <ul className="divide-y divide-border border-y border-border">
              {eligibilityItems.length > 0 ? (
                eligibilityItems.map((reqText, index) => (
                  <li key={index} className="flex min-w-0 items-start gap-3 py-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-text"
                    >
                      <Icon name="check" className="size-3.5" />
                    </span>
                    <p className="min-w-0 flex-1 text-sm leading-relaxed text-text [overflow-wrap:anywhere]">
                      {reqText}
                    </p>
                  </li>
                ))
              ) : (
                <li className="flex min-w-0 items-start gap-3 py-2.5">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-text"
                  >
                    <Icon name="check" className="size-3.5" />
                  </span>
                  <p className="min-w-0 flex-1 text-sm leading-relaxed text-text [overflow-wrap:anywhere]">
                    {fallbackEligibility}
                  </p>
                </li>
              )}
            </ul>

            {competition.councilRequired && (
              <CouncilSelectionNote className="rounded-lg bg-surface-page px-4 py-3" />
            )}

            {/* Thẻ đính kèm PDF thể lệ nổi bật */}
            {rulesFileUrl !== null ? (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-surface-page/60 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-danger-subtle text-danger"
                  >
                    <PdfGlyph className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-mono text-sm font-semibold text-text">
                      {rulesFilename}
                    </p>
                    <p className="text-xs text-muted">Tài liệu thể lệ chính thức (PDF)</p>
                  </div>
                </div>
                <a
                  href={rulesFileUrl}
                  download={rulesFilename}
                  className={cx(actionStyles("secondary", "sm"), "min-h-touch shrink-0")}
                >
                  Tải thể lệ PDF
                </a>
              </div>
            ) : (
              <div className="flex items-center gap-3 rounded-xl border border-dashed border-border px-3.5 py-2.5 text-sm text-muted">
                <PdfGlyph className="size-4 shrink-0 text-muted" />
                <span>Chưa có tệp thể lệ PDF.</span>
              </div>
            )}
          </section>

          {/* 4. Tiêu chí chấm điểm & Thể lệ chi tiết (mặc định thu gọn để giữ trang gọn gàng) */}
          <section
            aria-labelledby="rules-heading"
            className="flex min-w-0 flex-col gap-3.5 border-t border-border pt-5"
          >
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 id="rules-heading" className="text-xl font-bold text-text">
                  Tiêu chí chấm điểm &amp; Chi tiết thể lệ
                </h2>
                <p className="mt-0.5 text-sm text-muted">
                  {isRulesExpanded
                    ? "Thang điểm, cách xếp hạng khi bằng điểm và thể lệ chính thức."
                    : "Bấm Mở rộng để xem tiêu chí chấm và cách xếp hạng khi bằng điểm."}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                aria-expanded={isRulesExpanded}
                aria-controls={rulesContentId}
                onClick={() => setIsRulesExpanded((prev) => !prev)}
                className="min-h-touch shrink-0"
              >
                {isRulesExpanded ? "Thu gọn" : "Mở rộng"}
              </Button>
            </div>

            <div
              id={rulesContentId}
              hidden={!isRulesExpanded}
              className={cx("min-w-0 flex-col gap-5 pt-1", isRulesExpanded ? "flex" : "hidden")}
            >
              {orderedCriteria.length > 0 ? (
                <ol className="divide-y divide-border rounded-xl border border-border bg-surface">
                  {orderedCriteria.map((criterion, index) => (
                    <li key={criterion.id} className="flex min-w-0 items-start gap-3.5 px-4 py-3.5">
                      <span
                        aria-hidden="true"
                        className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-sunken font-mono text-xs font-semibold text-text"
                      >
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-text [overflow-wrap:anywhere]">
                            {criterion.name}
                          </span>
                          <span className="rounded-sm bg-primary-subtle px-2 py-0.5 font-mono text-xs font-medium text-primary-hover">
                            Ưu tiên #{criterion.tieBreakPriority}
                          </span>
                        </div>
                        {criterion.description !== null && criterion.description.trim() !== "" && (
                          <p className="mt-1 text-xs leading-relaxed text-muted [overflow-wrap:anywhere]">
                            {criterion.description}
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-muted">
                  Ban tổ chức chưa công bố bộ tiêu chí chấm điểm chi tiết cho cuộc thi này.
                </p>
              )}
            </div>
          </section>

          {/* 5. Đội đang tuyển (T-425): API-183 cần đăng nhập, chỉ hiện cho sinh viên */}
          {viewerState === "eligible-student" && availability.open && (
            <section
              aria-labelledby="recruiting-teams-heading"
              className="flex min-w-0 flex-col gap-3.5 border-t border-border pt-5"
            >
              <h2 id="recruiting-teams-heading" className="text-xl font-bold text-text">
                Đội đang tuyển
              </h2>
              <RecruitmentVersusDropNote />
              <RecruitingTeams
                competitionId={competition.id}
                joinedCompetitionIds={joinedCompetitionIds}
                headingLevel={3}
                pageSize={4}
              />
            </section>
          )}

          {/* 6. Lịch Phiên ghép đội */}
          <section
            aria-labelledby="drop-sessions-heading"
            className="flex min-w-0 flex-col gap-3.5 border-t border-border pt-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="drop-sessions-heading" className="text-xl font-bold text-text">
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
              <DropSchedule sessions={competition.dropSessions} nowMs={openedAtMs} />
            )}
          </section>
        </div>

        {/* Cột phải dính: Hạn đăng ký, 2 nút CTA & tiện ích nhanh */}
        <aside className="order-first flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-surface p-4 sm:gap-5 sm:p-5 lg:order-last lg:sticky lg:top-24 lg:rounded-none lg:border-0 lg:border-l lg:bg-transparent lg:p-0 lg:pl-7">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center justify-between gap-2 text-sm font-medium text-muted">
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
            </div>

            <time
              dateTime={competition.registrationDeadline}
              className="text-lg font-semibold tabular-nums text-text"
            >
              {formatVietnamDateTimeGmt7(competition.registrationDeadline)}
            </time>

            <span
              data-testid="deadline-countdown"
              data-tone={deadlineSummary.tone}
              data-remaining-seconds={remainingSeconds ?? undefined}
              aria-hidden="true"
              className={cx(
                "text-sm font-medium text-muted",
                deadlineSummary.tone === "expired" && "hidden",
              )}
            >
              {deadlineSummary.tone === "expired" ? null : deadlineSummary.text}
            </span>
            <span className="sr-only">{deadlineSummary.spokenText}</span>
            <span
              className="sr-only"
              aria-live="polite"
              aria-atomic="true"
              data-milestone={deadlineSummary.milestoneKey}
            >
              {deadlineSummary.milestoneAnnouncement}
            </span>
          </div>

          <div className="flex flex-col gap-2.5">
            {ctaDisabled ? (
              <>
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  aria-describedby={registrationReasonId}
                  className={cx(actionStyles("cta"), disabledStyles, "w-full")}
                >
                  Đã có đội
                </button>
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  aria-describedby={registrationReasonId}
                  className={cx(actionStyles("primary"), disabledStyles, "w-full")}
                >
                  Đăng ký ghép đội
                </button>
              </>
            ) : viewerState === "eligible-student" ? (
              <>
                <Link
                  href={buildHasTeamHref(competition.id)}
                  className={cx(actionStyles("cta"), "w-full")}
                >
                  Đã có đội
                </Link>
                <Link
                  href={buildDropRegisterHref(competition.id)}
                  className={cx(actionStyles("primary"), "w-full")}
                >
                  Đăng ký ghép đội
                </Link>
              </>
            ) : (
              <>
                <Button variant="cta" className="w-full" onClick={() => openLoginPrompt("team")}>
                  Đã có đội
                </Button>
                <Button
                  variant="primary"
                  className="w-full"
                  onClick={() => openLoginPrompt("drop")}
                >
                  Đăng ký ghép đội
                </Button>
              </>
            )}

            {ctaDisabled && ctaDisabledReason !== null && (
              <p
                id={registrationReasonId}
                ref={registrationReasonRef}
                tabIndex={-1}
                data-testid="registration-note"
                className="text-sm text-muted focus:outline-none"
              >
                {ctaDisabledReason}
              </p>
            )}
          </div>

          <CompetitionRecruitingAside
            competitionId={competition.id}
            isOpen={availability.open}
            viewerState={viewerState}
            initialOpenCount={initialOpenRecruitingCount}
            onRequestLogin={() => openLoginPrompt("recruit")}
          />

          {/* Tiện ích nhanh */}
          <div className="flex flex-col gap-1 border-t border-border pt-3 sm:pt-4">
            <button
              type="button"
              onClick={() => void handleCopyShareLink()}
              className="inline-flex min-h-touch w-fit items-center gap-2 rounded-lg px-2 text-sm font-medium text-text hover:bg-surface-sunken"
            >
              <ShareGlyph className="size-4 text-muted" />
              <span>Sao chép đường dẫn cuộc thi</span>
            </button>

            {copyFeedback !== null && (
              <p role="status" aria-live="polite" className="px-2 text-xs text-success">
                {copyFeedback}
              </p>
            )}

            {(competition.status === "RESULTS_PUBLISHED" || competition.status === "ARCHIVED") && (
              <Link
                href={{ pathname: `/competitions/${competition.slug}/results` }}
                className="inline-flex min-h-touch w-full items-center gap-2 rounded-lg px-2 text-sm font-medium text-primary hover:bg-primary-subtle"
              >
                <TrophyGlyph className="size-4" />
                <span>Xem kết quả đã công bố →</span>
              </Link>
            )}
          </div>
        </aside>
      </div>

      {/* Hộp thoại mời đăng nhập cho Khách (UF-01) */}
      <Dialog
        open={isLoginDialogVisible}
        onClose={() => setLoginDialogOpen(false)}
        title="Đăng nhập để tiếp tục"
        description={
          loginIntent === "team"
            ? "Bạn cần đăng nhập tài khoản sinh viên để tạo hoặc quản lý đội dự thi."
            : loginIntent === "recruit"
              ? "Bạn cần đăng nhập tài khoản sinh viên để xem danh sách đội đang tìm thành viên và gửi đơn xin vào đội."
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
