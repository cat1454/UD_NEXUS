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
import { resolveServerOffsetMs, startDeadlineCountdown } from "./detail-countdown";
import { CouncilSelectionNote } from "./council-selection-note";
import {
  buildCompetitionLoginUrl,
  buildDropRegisterHref,
  buildHasTeamHref,
  buildRulesDownloadFilename,
  formatCompetitionStatusLabel,
  formatCompetitionTemplate,
  formatDropSessionStatusLabel,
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
  resolveDropSessionBadgeStatus,
  resolveRegistrationAvailability,
  resolveRoundBadgeStatus,
  summarizeRegistrationDeadline,
  type CompetitionDetailData,
  type PrizeItem,
} from "./detail-view-models";
import { schoolVisual } from "@/lib/schools";
import { isRecord } from "@/lib/is-record";

import { RecruitingTeams, RecruitmentVersusDropNote } from "@/components/teams/recruiting-teams";

import { CompetitionDetailSkeleton } from "./competition-detail-skeleton";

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

type GuestActionIntent = "team" | "drop";

export type ViewerCtaState = "guest" | "eligible-student" | "suspended" | "ineligible-role";

export interface CompetitionDetailViewProps {
  readonly slug: string;
  /** `true` nếu phiên đã xác thực là sinh viên hợp lệ; `null` để kiểm tra qua `/api/v1/auth/session`. */
  readonly initialAuthenticated?: boolean | null;
  /** Trạng thái phân quyền CTA xác định trên server; `null` để kiểm tra qua `/api/v1/auth/session`. */
  readonly initialViewerState?: ViewerCtaState | null;
  /** Cuộc thi người xem đã có đội; dùng để ẩn nút gửi đơn vào đội khác. */
  readonly joinedCompetitionIds?: readonly string[];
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

function SparkGlyph({ className }: { readonly className?: string }) {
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
      <path d="m12 3 1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3Z" />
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

function PodiumTier({ rank, item }: { readonly rank: 1 | 2 | 3; readonly item: PrizeItem }) {
  const styles =
    rank === 1
      ? {
          order: "order-1 sm:order-2",
          height: "sm:min-h-[224px]",
          topBar: "bg-[#d4a017]",
          surface: "border-[#d4a017]/55 bg-amber-50/55",
          badge: "bg-amber-100 text-amber-900",
          iconBox: "bg-amber-100 text-amber-800",
          rankLabel: "Hạng 1",
          amountSize: "text-2xl",
          padding: "p-5 sm:p-6",
        }
      : rank === 2
        ? {
            order: "order-2 sm:order-1",
            height: "sm:min-h-[180px]",
            topBar: "bg-[#94a3b8]",
            surface: "border-border bg-surface-page/70",
            badge: "bg-slate-200 text-slate-800",
            iconBox: "bg-slate-200/80 text-slate-700",
            rankLabel: "Hạng 2",
            amountSize: "text-xl",
            padding: "p-4 sm:p-5",
          }
        : {
            order: "order-3 sm:order-3",
            height: "sm:min-h-[156px]",
            topBar: "bg-[#b8743d]",
            surface: "border-[#b8743d]/40 bg-orange-50/40",
            badge: "bg-orange-100 text-orange-900",
            iconBox: "bg-orange-100 text-orange-800",
            rankLabel: "Hạng 3",
            amountSize: "text-xl",
            padding: "p-4 sm:p-5",
          };

  return (
    <div
      data-podium-rank={rank}
      className={cx(
        "relative flex min-w-0 flex-col overflow-hidden rounded-xl border",
        styles.order,
        styles.height,
        styles.surface,
      )}
    >
      <span aria-hidden="true" className={cx("h-1.5 w-full shrink-0", styles.topBar)} />
      <div className={cx("flex min-w-0 flex-1 flex-col gap-3", styles.padding)}>
        <div className="flex items-center justify-between gap-2">
          <span
            className={cx(
              "inline-flex size-10 shrink-0 items-center justify-center rounded-full",
              styles.iconBox,
            )}
          >
            <TrophyGlyph className={rank === 1 ? "size-5" : "size-4.5"} />
          </span>
          <span className={cx("rounded-full px-2.5 py-0.5 text-xs font-semibold", styles.badge)}>
            {styles.rankLabel}
          </span>
        </div>

        <div className="mt-auto flex min-w-0 flex-col gap-1">
          <h3 className="text-sm font-semibold text-text [overflow-wrap:anywhere]">{item.title}</h3>
          {item.amount !== null && (
            <p
              className={cx(
                "font-mono font-bold tracking-tight tabular-nums text-text [overflow-wrap:anywhere]",
                styles.amountSize,
              )}
            >
              {item.amount}
            </p>
          )}
          {item.perks !== null && (
            <p className="mt-0.5 text-xs leading-relaxed text-muted [overflow-wrap:anywhere]">
              + {item.perks}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function CompetitionDetailView({
  slug,
  initialAuthenticated = null,
  initialViewerState = null,
  joinedCompetitionIds,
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
    />
  );
}

interface CompetitionDetailContentProps {
  readonly competition: CompetitionDetailData;
  readonly serverOffsetMs: number;
  readonly viewerState: ViewerCtaState;
  readonly joinedCompetitionIds?: readonly string[];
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
  const visual = schoolVisual(competition.organizerUnit.university.code);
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
      setCopyFeedback("Đã sao chép liên kết cuộc thi.");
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

      {/* Banner bìa riêng của cuộc thi (do BTC thiết kế / gán vào) */}
      <div className="min-w-0">
        {bannerUrl !== null ? (
          <div className="relative h-44 w-full overflow-hidden rounded-2xl border border-border bg-[#0b162c] sm:h-56 lg:h-64">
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
        ) : (
          <div
            aria-hidden="true"
            className="relative h-16 w-full overflow-hidden rounded-2xl border border-border sm:h-28"
            style={{
              background: `linear-gradient(120deg, color-mix(in srgb, ${visual.color} 16%, #ffffff), color-mix(in srgb, var(--color-primary) 10%, #f8fafc))`,
            }}
          >
            <span
              className="absolute inset-x-0 top-0 h-1.5"
              style={{ backgroundColor: visual.color }}
            />
            {visual.logoSrc && (
              <Image
                src={visual.logoSrc}
                alt=""
                width={96}
                height={96}
                className="pointer-events-none absolute -right-2 -bottom-4 size-24 object-contain opacity-15"
              />
            )}
          </div>
        )}
      </div>

      {/* Tiêu đề & nhận diện đơn vị tổ chức (nền trắng sạch, tương phản cao) */}
      <header className="flex min-w-0 flex-col gap-2.5 border-b border-border pb-4 sm:gap-3 sm:pb-6">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-1 inline-flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-4 w-1 shrink-0 rounded-full"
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
            <span className="font-mono text-xs font-semibold text-text">
              {competition.organizerUnit.university.code}
            </span>
          </div>
          <StatusBadge
            status={competition.status}
            label={formatCompetitionStatusLabel(competition.status)}
          />
          <span className="inline-flex items-center rounded-sm bg-surface-sunken px-2.5 py-0.5 text-xs font-medium text-muted">
            {formatCompetitionTemplate(competition.template)}
          </span>
          {competition.field !== null && competition.field.trim() !== "" && (
            <span className="inline-flex max-w-full items-center rounded-sm bg-primary-subtle px-2.5 py-0.5 text-xs font-medium text-primary-hover [overflow-wrap:anywhere]">
              {competition.field}
            </span>
          )}
        </div>

        <h1 className="text-2xl font-semibold tracking-tight text-text [overflow-wrap:anywhere] sm:text-3xl">
          {competition.title}
        </h1>

        <p className="text-sm text-muted [overflow-wrap:anywhere] sm:text-base">
          Đơn vị tổ chức:{" "}
          <span className="font-medium text-text">{competition.organizerUnit.name}</span> ·{" "}
          {competition.organizerUnit.university.name}
        </p>
      </header>

      {/* Bố cục editorial phẳng 2 cột: Cột nội dung chính + Cột hành động sticky bên phải */}
      <div className="grid min-w-0 grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-10">
        {/* Cột nội dung chính */}
        <div className="flex min-w-0 flex-col gap-9">
          {/* 1. Cơ cấu giải thưởng — đặt lên đầu, bục Giải Nhất cao hơn 2 giải còn lại */}
          {competition.prizeStructure !== null && competition.prizeStructure.trim() !== "" && (
            <section aria-labelledby="prizes-heading" className="flex min-w-0 flex-col gap-5">
              <div className="min-w-0">
                <h2 id="prizes-heading" className="text-xl font-semibold text-text">
                  Cơ cấu giải thưởng
                </h2>
                <p className="mt-0.5 text-sm text-muted">
                  Vinh danh các đội xuất sắc nhất kèm cúp, giấy chứng nhận và giải thưởng triển
                  vọng.
                </p>
              </div>

              {parsedPrizes.hasPodium && (
                <div className="grid min-w-0 grid-cols-1 gap-3.5 sm:grid-cols-3 sm:items-end">
                  {parsedPrizes.second && <PodiumTier rank={2} item={parsedPrizes.second} />}
                  {parsedPrizes.first && <PodiumTier rank={1} item={parsedPrizes.first} />}
                  {parsedPrizes.third && <PodiumTier rank={3} item={parsedPrizes.third} />}
                </div>
              )}

              {parsedPrizes.specials.length > 0 && (
                <div className="flex min-w-0 flex-col gap-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
                    Giải thưởng phụ &amp; Tiềm năng
                  </h3>
                  <ul className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {parsedPrizes.specials.map((prize) => (
                      <li
                        key={`${prize.title}-${prize.amount ?? ""}`}
                        className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-surface-page/50 px-4 py-3"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-primary"
                        >
                          <SparkGlyph className="size-4" />
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="text-sm font-semibold text-text [overflow-wrap:anywhere]">
                            {prize.title}
                          </span>
                          {prize.amount !== null && (
                            <span className="font-mono text-sm font-bold tabular-nums text-primary-hover">
                              {prize.amount}
                            </span>
                          )}
                          {prize.perks !== null && (
                            <span className="text-xs text-muted [overflow-wrap:anywhere]">
                              + {prize.perks}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {parsedPrizes.notes.length > 0 && (
                <div className="flex flex-col gap-1 text-sm text-muted">
                  {parsedPrizes.notes.map((note, idx) => (
                    <p key={idx} className="[overflow-wrap:anywhere]">
                      {note}
                    </p>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 2. Các giai đoạn thi — Connected Stepper phẳng (KHÔNG dùng ô nhựa) */}
          <section
            aria-labelledby="rounds-heading"
            className={cx(
              "flex min-w-0 flex-col gap-5",
              competition.prizeStructure !== null &&
                competition.prizeStructure.trim() !== "" &&
                "border-t border-border pt-7",
            )}
          >
            <div className="flex flex-col gap-0.5">
              <h2 id="rounds-heading" className="text-xl font-semibold text-text">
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
                  <span className="font-medium text-text">Chưa có lịch vòng thi.</span> Ban Tổ Chức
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
                          "relative flex min-w-0 flex-1 gap-4 pb-6 last:pb-0 md:flex-col md:gap-3 md:pb-0 md:pr-5 md:last:pr-0",
                          orderedRounds.length > 3 && "md:w-56 md:flex-none",
                        )}
                      >
                        {/* Thanh nối ngang (desktop) */}
                        {!isLast && (
                          <span
                            aria-hidden="true"
                            className={cx(
                              "absolute top-[18px] left-9 right-0 hidden h-[2px] md:block",
                              isDone ? "bg-success" : "bg-border",
                            )}
                          />
                        )}
                        {/* Thanh nối dọc (mobile) */}
                        {!isLast && (
                          <span
                            aria-hidden="true"
                            className={cx(
                              "absolute top-9 bottom-0 left-[17px] w-[2px] md:hidden",
                              isDone ? "bg-success" : "bg-border",
                            )}
                          />
                        )}

                        {/* Node mốc vòng */}
                        <span
                          aria-hidden="true"
                          className={cx(
                            "relative z-10 inline-flex size-9 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold",
                            isDone
                              ? "bg-success text-white"
                              : isActive
                                ? "bg-primary text-white ring-4 ring-primary/15"
                                : "border-2 border-border-control bg-surface text-muted",
                          )}
                        >
                          {isDone ? <Icon name="check" className="size-4" /> : seqText}
                        </span>

                        {/* Nội dung vòng đặt phẳng trên nền trắng */}
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-0.5 md:pt-0">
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

                          <dl className="mt-1 flex flex-col gap-1 text-xs text-muted">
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
            className="flex min-w-0 flex-col gap-5 border-t border-border pt-7"
          >
            <div className="min-w-0">
              <h2 id="requirements-heading" className="text-xl font-semibold text-text">
                Yêu cầu cuộc thi
              </h2>
              <p className="mt-0.5 text-sm text-muted">
                Kiểm tra nhanh điều kiện đội thi và tải tệp thể lệ chính thức từ Ban Tổ Chức.
              </p>
            </div>

            <ul className="divide-y divide-border border-y border-border">
              <li className="flex min-w-0 items-start gap-3 py-3.5">
                <span
                  aria-hidden="true"
                  className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-primary"
                >
                  <Icon name="check" className="size-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-muted">Quy mô đội</p>
                  <p className="text-sm font-semibold tabular-nums text-text">
                    {formatTeamSizeRange(
                      competition.interSchoolRequirement.minTeamSize,
                      competition.interSchoolRequirement.maxTeamSize,
                    )}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">Áp dụng khi chốt đội hợp lệ dự thi.</p>
                </div>
              </li>

              <li className="flex min-w-0 items-start gap-3 py-3.5">
                <span
                  aria-hidden="true"
                  className={cx(
                    "mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full",
                    competition.interSchoolRequirement.minUniversities <= 1
                      ? "bg-success-subtle text-success"
                      : "bg-primary-subtle text-primary",
                  )}
                >
                  <Icon name="check" className="size-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-text">
                    {formatInterSchoolRule(competition.interSchoolRequirement.minUniversities)}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatInterSchoolDescription(
                      competition.interSchoolRequirement.minUniversities,
                    )}
                  </p>
                </div>
              </li>

              <li className="flex min-w-0 items-start gap-3 py-3.5">
                <span
                  aria-hidden="true"
                  className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-muted"
                >
                  <Icon name="info" className="size-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-text">
                    {competition.field ?? "Đa lĩnh vực"} ·{" "}
                    {formatOrganizerUnitType(competition.organizerUnit.unitType)}
                  </p>
                  <p className="mt-0.5 text-xs text-muted [overflow-wrap:anywhere]">
                    Tổ chức bởi {competition.organizerUnit.name}
                  </p>
                  {competition.contactEmail && (
                    <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                      Liên hệ:
                      <a
                        href={`mailto:${competition.contactEmail}`}
                        className="inline-flex min-h-touch items-center text-sm font-medium text-primary underline underline-offset-4 [overflow-wrap:anywhere] hover:text-primary-hover md:min-h-target"
                      >
                        {competition.contactEmail}
                      </a>
                    </p>
                  )}
                </div>
              </li>

              {eligibilityItems.length > 0 ? (
                eligibilityItems.map((reqText, index) => (
                  <li key={index} className="flex min-w-0 items-start gap-3 py-3.5">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-text"
                    >
                      <Icon name="check" className="size-3.5" />
                    </span>
                    <p className="min-w-0 flex-1 text-sm leading-relaxed text-text [overflow-wrap:anywhere]">
                      {reqText}
                    </p>
                  </li>
                ))
              ) : (
                <li className="flex min-w-0 items-start gap-3 py-3.5">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-text"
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
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-surface-page/60 px-4 py-3.5">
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
              <div className="flex items-center gap-3 rounded-xl border border-dashed border-border px-4 py-3 text-sm text-muted">
                <PdfGlyph className="size-4 shrink-0 text-muted" />
                <span>Chưa có tệp thể lệ PDF.</span>
              </div>
            )}
          </section>

          {/* 4. Tiêu chí chấm điểm & Thể lệ chi tiết (mặc định thu gọn để giữ trang gọn gàng) */}
          <section
            aria-labelledby="rules-heading"
            className="flex min-w-0 flex-col gap-4 border-t border-border pt-7"
          >
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 id="rules-heading" className="text-xl font-semibold text-text">
                  Tiêu chí chấm điểm &amp; Chi tiết thể lệ
                </h2>
                <p className="mt-0.5 text-sm text-muted">
                  {isRulesExpanded
                    ? "Thang điểm, thứ tự ưu tiên phá hòa và nội dung thể lệ chính thức."
                    : "Bấm Mở rộng để xem chi tiết tiêu chí chấm điểm và thứ tự ưu tiên phá hòa."}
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
                  Ban Tổ Chức chưa công bố bộ tiêu chí chấm điểm chi tiết cho cuộc thi này.
                </p>
              )}
            </div>
          </section>

          {/* 5. Đội đang tuyển (T-425): API-183 cần đăng nhập, chỉ hiện cho sinh viên */}
          {viewerState === "eligible-student" && availability.open && (
            <section
              aria-labelledby="recruiting-teams-heading"
              className="flex min-w-0 flex-col gap-4 border-t border-border pt-7"
            >
              <h2 id="recruiting-teams-heading" className="text-xl font-semibold text-text">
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
            className="flex min-w-0 flex-col gap-4 border-t border-border pt-7"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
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
              <ul className="divide-y divide-border border-y border-border">
                {competition.dropSessions.map((session) => (
                  <li
                    key={session.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                  >
                    <div className="flex flex-col gap-0.5">
                      <time
                        dateTime={session.startsAt}
                        className="text-sm font-semibold tabular-nums text-text"
                      >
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

          {/* Tiện ích nhanh */}
          <div className="flex flex-col gap-1 border-t border-border pt-3 sm:pt-4">
            <button
              type="button"
              onClick={() => void handleCopyShareLink()}
              className="inline-flex min-h-touch w-fit items-center gap-2 rounded-lg px-2 text-sm font-medium text-text hover:bg-surface-sunken"
            >
              <ShareGlyph className="size-4 text-muted" />
              <span>Sao chép liên kết cuộc thi</span>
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
