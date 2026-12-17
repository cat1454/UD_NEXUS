"use client";
// Màn hình Chi tiết cuộc thi (SC-02, T-042, G02):
// - Gọi GET /api/v1/competitions/[slug] (API-17) và gắn link tải thể lệ API-18.
// - 5 khối nội dung: (1) Bảng tóm lược 4 hạng mục, (2) Dòng thời gian vòng thi ngang,
//   (3) Thể lệ PDF thu gọn, (4) Lịch Phiên ghép đội, (5) Thanh điều hướng 2 luồng đăng ký.
import type { Route } from "next";
import Link from "next/link";
import { useCallback, useEffect, useId, useState } from "react";

import {
  Button,
  Dialog,
  EmptyState,
  ErrorAlert,
  Icon,
  NotFoundState,
  StatusBadge,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import type { CountdownTone } from "@/components/ui/countdown";
import { cx } from "@/components/ui/cx";
import {
  buildDropRegisterHref,
  buildHasTeamHref,
  buildRulesDownloadFilename,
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
  | { readonly kind: "ready"; readonly data: CompetitionDetailData }
  | { readonly kind: "not-found" }
  | {
      readonly kind: "error";
      readonly message: string;
      readonly hint: string;
      readonly correlationId?: string;
    };

type GuestActionIntent = "team" | "drop";

export interface CompetitionDetailViewProps {
  readonly slug: string;
  /** `true` nếu phiên đã xác thực trên server; `null` để kiểm tra qua `/api/v1/auth/session`. */
  readonly initialAuthenticated?: boolean | null;
  /** Dữ liệu truyền sẵn cho kiểm thử hoặc SSR; nếu bỏ trống sẽ gọi API-17 ở client. */
  readonly initialCompetition?: CompetitionDetailData | null;
  /** Trạng thái lỗi khởi tạo cho kiểm thử (ví dụ `"not-found"`). */
  readonly initialStatus?: "not-found" | "error";
  /** Mốc thời gian cố định (ms) dùng tính tóm tắt đếm ngược để SSR/test đồng nhất. */
  readonly referenceNowMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function CompetitionDetailView({
  slug,
  initialAuthenticated = null,
  initialCompetition,
  initialStatus,
  referenceNowMs,
}: CompetitionDetailViewProps) {
  const rulesContentId = useId();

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
      return { kind: "ready", data: initialCompetition };
    }
    return { kind: "loading" };
  });

  const [attempt, setAttempt] = useState(0);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(initialAuthenticated === true);
  const [isRulesExpanded, setIsRulesExpanded] = useState(false);
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [loginIntent, setLoginIntent] = useState<GuestActionIntent>("team");
  const [nowMs, setNowMs] = useState<number>(() => referenceNowMs ?? Date.now());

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
        const body: unknown = await response.json().catch(() => null);
        if (!response.ok || !isRecord(body)) {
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
        setLoadState({ kind: "ready", data: body as unknown as CompetitionDetailData });
        if (referenceNowMs === undefined) {
          setNowMs(Date.now());
        }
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
  }, [attempt, initialCompetition, initialStatus, referenceNowMs, slug]);

  useEffect(() => {
    if (initialAuthenticated !== null) return;
    const controller = new AbortController();
    fetch("/api/v1/auth/session", {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status !== 200) {
          setIsAuthenticated(false);
          return;
        }
        const body: unknown = await res.json().catch(() => null);
        const suspended =
          isRecord(body) &&
          (body.accountStatus === "SUSPENDED" || body.sessionScope === "SUSPENDED_APPEAL_ONLY");
        setIsAuthenticated(!suspended);
      })
      .catch(() => {
        setIsAuthenticated(false);
      });
    return () => controller.abort();
  }, [initialAuthenticated]);

  if (loadState.kind === "loading") {
    return <CompetitionDetailSkeleton />;
  }

  if (loadState.kind === "not-found") {
    return (
      <NotFoundState
        headingLevel={1}
        title="Không tìm thấy nội dung"
        description="Cuộc thi không tồn tại, đã bị gỡ hoặc bạn không có quyền xem bản nháp."
        backHref={"/competitions" as Route}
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

  const competition = loadState.data;
  const deadlineSummary = summarizeRegistrationDeadline(competition.registrationDeadline, nowMs);
  const orderedRounds = [...competition.rounds].sort((a, b) => a.seq - b.seq);
  const orderedCriteria = [...competition.rubricCriteria].sort(
    (a, b) => a.displayOrder - b.displayOrder || a.tieBreakPriority - b.tieBreakPriority,
  );
  const returnToPath = `/competitions/${competition.slug}`;

  function openLoginPrompt(intent: GuestActionIntent) {
    setLoginIntent(intent);
    setLoginDialogOpen(true);
  }

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Đường dẫn quay lại">
        <Link
          href="/competitions"
          className="inline-flex min-h-touch w-fit items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          <span aria-hidden="true">←</span>
          <span>Danh sách cuộc thi</span>
        </Link>
      </nav>

      {/* Đầu trang cuộc thi */}
      <header className="flex flex-col gap-3 rounded-xl bg-hero px-5 py-6 sm:px-8 sm:py-7">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            status={competition.status}
            label={formatCompetitionStatusLabel(competition.status)}
          />
          <span className="inline-flex items-center rounded-sm bg-surface px-2.5 py-0.5 text-xs font-medium text-muted">
            {formatCompetitionTemplate(competition.template)}
          </span>
          {competition.field !== null && competition.field.trim() !== "" && (
            <span className="inline-flex items-center rounded-sm bg-primary-subtle px-2.5 py-0.5 text-xs font-medium text-primary-hover">
              {competition.field}
            </span>
          )}
        </div>
        <h1 className="text-2xl font-semibold text-text sm:text-3xl">{competition.title}</h1>
        <p className="text-sm text-muted sm:text-base">
          Đơn vị tổ chức:{" "}
          <span className="font-medium text-text">{competition.organizerUnit.name}</span> ·{" "}
          {competition.organizerUnit.university.name} ({competition.organizerUnit.university.code})
        </p>
      </header>

      {/* Khối 1: Bảng tóm lược 4 hạng mục */}
      <section aria-labelledby="summary-heading">
        <h2 id="summary-heading" className="sr-only">
          Tóm lược 4 hạng mục cuộc thi
        </h2>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* 1. Hạn đăng ký */}
          <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-sm">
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
              <span className="text-xs font-medium text-muted">{deadlineSummary.text}</span>
            </dd>
          </div>

          {/* 2. Quy mô đội */}
          <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-sm">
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

          {/* 3. Yêu cầu liên trường (QT3) */}
          <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-sm">
            <dt className="inline-flex items-center gap-1.5 text-sm font-medium text-muted">
              <Icon name="check" className="text-success" />
              <span>Yêu cầu liên trường (QT3)</span>
            </dt>
            <dd className="flex flex-col gap-1">
              <span className="text-base font-semibold text-text">
                {formatInterSchoolRule(competition.interSchoolRequirement.minUniversities)}
              </span>
              <span className="text-xs text-muted">Theo quy định liên trường ĐHĐN</span>
            </dd>
          </div>

          {/* 4. Lĩnh vực / Đơn vị tổ chức */}
          <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-sm">
            <dt className="inline-flex items-center gap-1.5 text-sm font-medium text-muted">
              <Icon name="calendar" className="text-primary" />
              <span>Lĩnh vực &amp; Đơn vị tổ chức</span>
            </dt>
            <dd className="flex flex-col gap-1">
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
      <section aria-labelledby="rounds-heading" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="rounds-heading" className="text-xl font-semibold text-text">
            Dòng thời gian vòng thi
          </h2>
          <span className="text-xs text-muted sm:hidden">Vuốt ngang để xem các vòng</span>
        </div>

        {orderedRounds.length === 0 ? (
          <EmptyState
            title="Chưa có lịch vòng thi"
            description="Ban tổ chức chưa công bố chi tiết các vòng thi cho cuộc thi này."
            icon="calendar"
            headingLevel={3}
          />
        ) : (
          <div
            role="region"
            aria-label="Dòng thời gian các vòng thi"
            tabIndex={0}
            className="w-full snap-x snap-mandatory overflow-x-auto pb-2 scroll-smooth"
          >
            <ol className="flex w-max min-w-full gap-4">
              {orderedRounds.map((round) => (
                <li
                  key={round.id}
                  className="flex w-64 shrink-0 snap-start flex-col gap-2.5 rounded-lg border border-border bg-surface p-4 shadow-sm sm:w-72"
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
                  <h3 className="text-base font-semibold text-text">{round.name}</h3>
                  <dl className="mt-auto flex flex-col gap-1 border-t border-border pt-2.5 text-xs text-muted">
                    <div className="flex justify-between gap-2">
                      <dt>Mở vòng:</dt>
                      <dd className="font-medium text-text">
                        {formatVietnamDateTimeGmt7(round.opensAt)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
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
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        {/* Khối 3: Thể lệ PDF thu gọn */}
        <section
          aria-labelledby="rules-heading"
          className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="rules-heading" className="text-xl font-semibold text-text">
              Thể lệ &amp; Tiêu chí
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {competition.rulesFileUrl !== null ? (
                <a
                  href={competition.rulesFileUrl}
                  download={buildRulesDownloadFilename(competition.slug)}
                  className={actionStyles("secondary", "sm")}
                >
                  Tải thể lệ PDF
                </a>
              ) : (
                <span className="text-sm text-muted">Chưa có tệp thể lệ PDF.</span>
              )}
              <Button
                variant="secondary"
                size="sm"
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
            className={cx("flex-col gap-4 border-t border-border pt-4", isRulesExpanded ? "flex" : "hidden")}
          >
            <div>
              <h3 className="text-sm font-semibold text-text">Đối tượng &amp; Điều kiện dự thi</h3>
              <p className="mt-1 whitespace-pre-line text-sm text-muted">
                {competition.eligibilitySummary ??
                  "Sinh viên các trường thành viên thuộc Đại học Đà Nẵng đáp ứng quy mô đội và điều kiện liên trường."}
              </p>
            </div>

            {competition.prizeStructure !== null && competition.prizeStructure.trim() !== "" && (
              <div>
                <h3 className="text-sm font-semibold text-text">Cơ cấu giải thưởng</h3>
                <p className="mt-1 whitespace-pre-line text-sm text-muted">
                  {competition.prizeStructure}
                </p>
              </div>
            )}

            {orderedCriteria.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-text">Tiêu chí chấm điểm</h3>
                <ol className="mt-2 flex flex-col gap-2">
                  {orderedCriteria.map((criterion) => (
                    <li
                      key={criterion.id}
                      className="rounded-md bg-surface-sunken px-3 py-2 text-sm"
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
          className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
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
              description="Hiện chưa có lịch Phiên ghép đội mới. Bạn có thể tự lập đội nếu đã có đủ thành viên hoặc quay lại kiểm tra sau."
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
                      {session.batch === 0 ? "Phiên chính thức" : `Phiên bổ sung đợt ${session.batch}`}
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

      {/* Khối 5: Thanh điều hướng 2 luồng đăng ký */}
      <section
        aria-labelledby="registration-actions-heading"
        className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6"
      >
        <div className="flex flex-col gap-1">
          <h2 id="registration-actions-heading" className="text-lg font-semibold text-text">
            Sẵn sàng tham gia cuộc thi?
          </h2>
          <p className="text-sm text-muted">
            Chọn lập hoặc quản lý đội nếu bạn đã có nhóm, hoặc đăng ký Phiên ghép đội để tìm đồng
            đội liên trường.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:shrink-0 sm:items-center">
          {isAuthenticated ? (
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
      </section>

      {/* Hộp thoại mời đăng nhập cho Khách (UF-01) */}
      <Dialog
        open={loginDialogOpen}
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
            <Link
              href={{ pathname: "/login", query: { returnTo: returnToPath } }}
              className={actionStyles("cta")}
            >
              Đăng nhập ngay
            </Link>
          </>
        }
      >
        <p className="text-sm text-muted">
          Sau khi đăng nhập và hoàn tất chấp thuận điều khoản, hệ thống sẽ đưa bạn quay lại ngay
          trang cuộc thi <span className="font-medium text-text">{competition.title}</span>.
        </p>
      </Dialog>
    </div>
  );
}
