"use client";
// Giao diện Trang chủ sau đăng nhập tại /home (T-420).
// Sinh viên thấy đội của mình, hạn nộp gần nhất và cuộc thi đang mở;
// vai trò khác thấy lối tắt vào không gian làm việc của mình.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  SUBMISSION_STATE_LABELS,
  submissionHref,
  type TeamDeadlineItem,
} from "@/components/feed/feed-model";
import { CompetitionLogo } from "@/components/competitions/competition-logo";
import { navigation, type Destination, type Viewer } from "@/components/shell/navigation";
import { SymbolIcon } from "@/components/shell/symbol-icon";
import { loadOpenCompetitions, type OpenCompetitions } from "@/components/shell/open-competitions";
import { registrationLeft } from "@/components/shell/open-competitions-marquee";
import { EmptyState, ErrorAlert, Icon, LoadingSkeleton, StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { DeadlineStrip, type DeadlineStripEntry } from "@/components/ui/deadline-strip";
import { DEADLINE_WARNING_SECONDS } from "@/components/ui/countdown";
import { competitionColor } from "@/lib/competition-color";
import type { MyTeamSummaryItem } from "@/lib/teams/server-data";
import {
  describeTeamStatusLabel,
  formatVietnamDateTime,
  formatTeamMemberRole,
} from "@/lib/teams/view-models";

const DEADLINES_URL = "/api/v1/me/submission-deadlines?limit=5";
const MAX_HOME_TEAMS = 6;
const MAX_HOME_COMPETITIONS = 6;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

const REMAINING_TONES = {
  normal: "text-text",
  warning: "text-warning",
  danger: "text-danger",
} as const;

export interface SignedInHomeViewProps {
  readonly viewer: Viewer;
  readonly initialTeams: readonly MyTeamSummaryItem[];
  readonly teamsLoadError?: boolean;
  /** Cho phép truyền trước dữ liệu hạn nộp và cuộc thi trong unit test SSR. */
  readonly initialDeadlinesState?: DeadlinesState;
  readonly initialCompetitionsState?: OpenCompetitionsState;
  readonly referenceNowMs?: number;
}

export type DeadlinesState =
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string; readonly hint?: string }
  | {
      readonly kind: "ready";
      readonly items: readonly TeamDeadlineItem[];
      readonly serverNowMs: number;
    };

export type OpenCompetitionsState = { readonly kind: "loading" } | OpenCompetitions;

function formatRemainingDeadline(
  iso: string,
  nowMs: number,
): {
  readonly label: string;
  readonly tone: "normal" | "warning" | "danger";
} {
  const diffMs = Date.parse(iso) - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) {
    return { label: "Sắp hết hạn", tone: "danger" };
  }
  if (diffMs <= MINUTE_MS) {
    return { label: `Còn ${Math.max(1, Math.ceil(diffMs / 1000))} giây`, tone: "danger" };
  }
  const warning = diffMs < DEADLINE_WARNING_SECONDS * 1000;
  if (diffMs < HOUR_MS) {
    return {
      label: `Còn ${Math.ceil(diffMs / MINUTE_MS)} phút`,
      tone: warning ? "warning" : "normal",
    };
  }
  if (diffMs < DAY_MS) {
    return {
      label: `Còn ${Math.floor(diffMs / HOUR_MS)} giờ`,
      tone: warning ? "warning" : "normal",
    };
  }
  return {
    label: `Còn ${Math.floor(diffMs / DAY_MS)} ngày`,
    tone: warning ? "warning" : "normal",
  };
}

const WORKSPACE_ACCENT: Readonly<
  Record<string, { readonly tone: string; readonly icon: Destination["icon"] }>
> = {
  "/admin": { tone: "bg-warning-subtle text-warning", icon: "grid" },
  "/organizer": { tone: "bg-primary-subtle text-primary", icon: "trophy" },
  "/judge": { tone: "bg-info-subtle text-info", icon: "feed" },
  "/mentor": { tone: "bg-success-subtle text-success", icon: "clock" },
  "/lecturer": { tone: "bg-primary-subtle text-primary", icon: "lab" },
  "/research/unit": { tone: "bg-info-subtle text-info", icon: "lab" },
};

function WorkspaceShortcuts({
  viewer,
  title,
  prominent,
}: {
  readonly viewer: Viewer;
  readonly title: string;
  readonly prominent: boolean;
}) {
  const extraWorkspaces = navigation(viewer, "/home").choices.filter(
    (choice) => choice.root !== "/",
  );

  if (extraWorkspaces.length === 0) {
    if (!prominent) return null;
    return (
      <section aria-labelledby="home-workspaces-heading" className="flex flex-col gap-4">
        <h2 id="home-workspaces-heading" className="text-xl font-semibold text-text">
          {title}
        </h2>
        <EmptyState
          title="Chưa có không gian làm việc nào được gán"
          description="Bạn chưa thuộc đơn vị tổ chức, hội đồng chấm hay nhóm cố vấn nào. Bạn vẫn xem được cuộc thi hoặc đăng ký đơn vị mới."
          action={
            <div className="flex flex-wrap gap-3">
              <Link
                href={{ pathname: "/competitions" }}
                prefetch={false}
                className={actionStyles("primary", "sm")}
              >
                Xem cuộc thi
              </Link>
              <Link
                href={{ pathname: "/organizer/units/new" }}
                prefetch={false}
                className={actionStyles("secondary", "sm")}
              >
                Đăng ký đơn vị tổ chức
              </Link>
              <Link
                href={{ pathname: "/me" }}
                prefetch={false}
                className={actionStyles("secondary", "sm")}
              >
                Hồ sơ của tôi
              </Link>
            </div>
          }
        />
      </section>
    );
  }

  return (
    <section aria-labelledby="home-workspaces-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="home-workspaces-heading" className="text-xl font-semibold text-text">
          {title}
        </h2>
      </div>
      <div
        className={`grid gap-4 ${prominent ? "md:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3"}`}
      >
        {extraWorkspaces.map((workspace) => {
          const accent = WORKSPACE_ACCENT[workspace.root] ?? {
            tone: "bg-primary-subtle text-primary",
            icon: "grid" as const,
          };
          return (
            <article
              key={workspace.root}
              className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-sm transition-[border-color,box-shadow] duration-(--duration-fast) hover:border-primary/50 hover:shadow-md"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`inline-flex size-10 shrink-0 items-center justify-center rounded-md ${accent.tone}`}
                  >
                    <SymbolIcon name={accent.icon} size={20} />
                  </span>
                  <h3 className="truncate text-lg font-semibold text-text">{workspace.label}</h3>
                </div>
                <Link
                  href={{ pathname: workspace.home }}
                  prefetch={false}
                  className={actionStyles(prominent ? "primary" : "secondary", "sm")}
                >
                  Mở không gian
                </Link>
              </div>
              {prominent && (
                <ul className="flex flex-wrap gap-2">
                  {workspace.items
                    .filter((item) => item.href !== workspace.home)
                    .slice(0, 5)
                    .map((item) => (
                      <li key={item.href}>
                        <Link
                          href={{ pathname: item.href }}
                          prefetch={false}
                          className="inline-flex min-h-touch items-center rounded-md border border-border bg-surface-page px-3 text-sm font-medium text-text hover:border-primary hover:bg-primary-subtle hover:text-primary"
                        >
                          {item.label}
                        </Link>
                      </li>
                    ))}
                </ul>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

async function loadMyDeadlines(signal: AbortSignal): Promise<DeadlinesState> {
  try {
    const response = await fetch(DEADLINES_URL, {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal,
    });
    if (!response.ok) {
      const errorBody = (await response.json().catch(() => null)) as {
        message?: string;
        hint?: string;
      } | null;
      return {
        kind: "error",
        message: errorBody?.message ?? "Không tải được danh sách hạn nộp bài gần nhất.",
        hint: errorBody?.hint ?? "Vui lòng bấm Thử lại sau ít giây.",
      };
    }
    const body = (await response.json()) as { data?: TeamDeadlineItem[] };
    const dateHeader = Date.parse(response.headers.get("date") ?? "");
    const serverNowMs = Number.isFinite(dateHeader) ? dateHeader : Date.now();
    return {
      kind: "ready",
      items: Array.isArray(body.data) ? body.data : [],
      serverNowMs,
    };
  } catch {
    return {
      kind: "error",
      message: "Không thể kết nối để tải hạn nộp bài.",
      hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
    };
  }
}

export function SignedInHomeView({
  viewer,
  initialTeams,
  teamsLoadError = false,
  initialDeadlinesState,
  initialCompetitionsState,
  referenceNowMs,
}: SignedInHomeViewProps) {
  const router = useRouter();
  const isStudent = viewer.system === "STUDENT";
  const displayName = viewer.displayName?.trim();

  const [deadlinesState, setDeadlinesState] = useState<DeadlinesState>(
    initialDeadlinesState ?? { kind: "loading" },
  );
  const [competitionsState, setCompetitionsState] = useState<OpenCompetitionsState>(
    initialCompetitionsState ?? { kind: "loading" },
  );
  const deadlinesAbortRef = useRef<AbortController | null>(null);
  const competitionsAbortRef = useRef<AbortController | null>(null);

  const retryDeadlines = useCallback(() => {
    deadlinesAbortRef.current?.abort();
    const controller = new AbortController();
    deadlinesAbortRef.current = controller;
    setDeadlinesState({ kind: "loading" });
    void loadMyDeadlines(controller.signal).then((state) => {
      if (!controller.signal.aborted) setDeadlinesState(state);
    });
  }, []);

  const retryCompetitions = useCallback(() => {
    competitionsAbortRef.current?.abort();
    const controller = new AbortController();
    competitionsAbortRef.current = controller;
    setCompetitionsState({ kind: "loading" });
    void loadOpenCompetitions(controller.signal).then((result) => {
      if (!controller.signal.aborted) setCompetitionsState(result);
    });
  }, []);

  useEffect(() => {
    if (!isStudent) return;
    const deadlineController = initialDeadlinesState === undefined ? new AbortController() : null;
    const competitionController =
      initialCompetitionsState === undefined ? new AbortController() : null;
    if (deadlineController) {
      deadlinesAbortRef.current = deadlineController;
      void loadMyDeadlines(deadlineController.signal).then((state) => {
        if (!deadlineController.signal.aborted) setDeadlinesState(state);
      });
    }
    if (competitionController) {
      competitionsAbortRef.current = competitionController;
      void loadOpenCompetitions(competitionController.signal).then((result) => {
        if (!competitionController.signal.aborted) setCompetitionsState(result);
      });
    }
    return () => {
      deadlineController?.abort();
      competitionController?.abort();
    };
  }, [initialCompetitionsState, initialDeadlinesState, isStudent]);

  const visibleTeams = initialTeams.slice(0, MAX_HOME_TEAMS);
  const nowForCompetitions =
    referenceNowMs ??
    (competitionsState.kind === "ready" ? Date.parse(competitionsState.serverTime) : 0);

  // Dải lịch chỉ hiện khi đã biết cả hai loại hạn, để ngày trống luôn có nghĩa là không có hạn.
  const stripNowMs =
    deadlinesState.kind === "ready" && competitionsState.kind === "ready"
      ? (referenceNowMs ?? deadlinesState.serverNowMs)
      : null;
  const stripEntries: DeadlineStripEntry[] = [
    ...(deadlinesState.kind === "ready" ? deadlinesState.items : []).map((item) => ({
      key: `${item.teamId}:${item.roundId}`,
      iso: item.submissionDeadline,
      label: `Hạn nộp bài: ${item.teamName}, ${item.roundName}`,
      kind: "mine" as const,
      color: competitionColor(item.competitionId, item.competitionAppearance?.themeColor),
    })),
    ...(competitionsState.kind === "ready" ? competitionsState.items : []).map((item) => ({
      key: item.id,
      iso: item.registrationDeadline,
      label: `Hạn đăng ký: ${item.title}`,
      kind: "open" as const,
      color: competitionColor(item.id, item.appearance?.themeColor),
    })),
  ];

  return (
    <div className="flex flex-col gap-8 pb-4 md:gap-10">
      <header className="flex flex-col gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Trang chủ</h1>
        <p className="max-w-2xl text-sm text-muted sm:text-base">
          {displayName ? `Xin chào, ${displayName}. ` : ""}
          {isStudent
            ? "Theo dõi đội thi của bạn, các hạn nộp gần nhất và những cuộc thi đang mở đăng ký."
            : "Chọn nhanh không gian làm việc được phân quyền cho tài khoản của bạn."}
        </p>
      </header>

      {isStudent ? (
        <>
          {stripNowMs !== null && (
            <DeadlineStrip
              label="Hạn trong ba tuần tới"
              nowMs={stripNowMs}
              entries={stripEntries}
            />
          )}
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start lg:gap-14">
            {/* Hạn nộp gần nhất */}
            <section aria-labelledby="home-deadlines-heading" className="flex flex-col gap-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="home-deadlines-heading" className="text-xl font-semibold text-text">
                  Hạn nộp gần nhất
                </h2>
                <Link
                  href={{ pathname: "/teams" }}
                  prefetch={false}
                  className="inline-flex min-h-touch items-center text-sm font-medium text-primary underline-offset-4 hover:underline md:min-h-target"
                >
                  Xem đội của tôi
                </Link>
              </div>

              {deadlinesState.kind === "loading" ? (
                <LoadingSkeleton variant="lines" count={4} label="Đang tải hạn nộp gần nhất" />
              ) : deadlinesState.kind === "error" ? (
                <ErrorAlert
                  title="Không tải được hạn nộp bài"
                  message={deadlinesState.message}
                  hint={deadlinesState.hint}
                  onRetry={retryDeadlines}
                />
              ) : deadlinesState.items.length === 0 ? (
                <EmptyState
                  title="Chưa có hạn nộp bài nào sắp tới"
                  description="Khi bạn vào đội thi ở một cuộc thi có vòng đang mở, hạn nộp gần nhất sẽ hiện tại đây."
                  action={
                    <Link
                      href={{ pathname: "/competitions" }}
                      prefetch={false}
                      className={actionStyles("secondary", "sm")}
                    >
                      Khám phá cuộc thi
                    </Link>
                  }
                />
              ) : (
                <ul className="border-b border-border">
                  {deadlinesState.items.map((item) => {
                    const remaining = formatRemainingDeadline(
                      item.submissionDeadline,
                      referenceNowMs ?? deadlinesState.serverNowMs,
                    );
                    return (
                      <li
                        key={`${item.teamId}:${item.roundId}`}
                        className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 border-t border-border py-4"
                      >
                        <CompetitionLogo
                          id={item.competitionId}
                          title={item.competitionTitle}
                          bannerUrl={item.competitionBannerUrl}
                          appearance={item.competitionAppearance}
                        />
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-text">
                            <Link
                              href={{ pathname: submissionHref(item) }}
                              prefetch={false}
                              className="inline-flex min-h-touch items-center underline-offset-4 hover:text-primary hover:underline md:min-h-target"
                            >
                              {item.competitionTitle}
                            </Link>
                          </h3>
                          <p className="text-sm text-muted">
                            {item.teamName}, {item.roundName}
                          </p>
                          <p className="text-sm text-text">
                            Hạn nộp {formatVietnamDateTime(item.submissionDeadline)}
                          </p>
                          <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${REMAINING_TONES[remaining.tone]}`}
                            >
                              <Icon name={remaining.tone === "normal" ? "clock" : "alert"} />
                              {remaining.label}
                            </span>
                            <span className="text-text">{SUBMISSION_STATE_LABELS[item.state]}</span>
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Đội của mình */}
            <section aria-labelledby="home-teams-heading" className="flex flex-col gap-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="home-teams-heading" className="text-xl font-semibold text-text">
                  Đội của mình
                </h2>
                <Link
                  href={{ pathname: "/teams" }}
                  prefetch={false}
                  className="inline-flex min-h-touch items-center text-sm font-medium text-primary underline-offset-4 hover:underline md:min-h-target"
                >
                  {initialTeams.length > MAX_HOME_TEAMS ? "Xem tất cả đội" : "Quản lý đội"}
                </Link>
              </div>

              {teamsLoadError ? (
                <ErrorAlert
                  title="Không tải được danh sách đội"
                  message="Đã xảy ra lỗi khi tải các đội thi của bạn."
                  hint="Bấm Thử lại để tải lại dữ liệu mới nhất."
                  onRetry={() => router.refresh()}
                />
              ) : visibleTeams.length === 0 ? (
                <EmptyState
                  title="Bạn chưa vào đội thi nào"
                  description="Tạo đội thi mới hoặc nhập mã mời 6 ký tự từ Trưởng nhóm để bắt đầu."
                  action={
                    <div className="flex flex-wrap gap-3">
                      <Link
                        href={{ pathname: "/teams/new" }}
                        prefetch={false}
                        className={actionStyles("cta", "sm")}
                      >
                        Tạo đội mới
                      </Link>
                      <Link
                        href={{ pathname: "/teams" }}
                        prefetch={false}
                        className={actionStyles("secondary", "sm")}
                      >
                        Vào đội bằng mã mời
                      </Link>
                    </div>
                  }
                />
              ) : (
                <ul className="border-b border-border">
                  {visibleTeams.map((team) => (
                    <li
                      key={team.teamId}
                      className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 border-t border-border py-4 text-sm"
                    >
                      <CompetitionLogo
                        id={team.competition.id}
                        title={team.competition.title}
                        slug={team.competition.slug}
                        bannerUrl={team.competition.bannerUrl}
                        appearance={team.competition.appearance}
                      />
                      <div className="flex min-w-0 flex-col gap-1">
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="min-w-0 text-base font-semibold text-text">
                            <Link
                              href={{ pathname: `/teams/${team.teamId}` }}
                              prefetch={false}
                              className="inline-flex min-h-touch items-center gap-2 underline-offset-4 hover:text-primary hover:underline md:min-h-target"
                            >
                              {team.name}
                            </Link>
                          </h3>
                          <StatusBadge
                            status={team.status}
                            label={describeTeamStatusLabel(team.status)}
                          />
                        </div>
                        <p className="text-muted">{team.competition.title}</p>
                        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-muted">
                          <div className="flex gap-1">
                            <dt>Vai trò:</dt>
                            <dd className="font-semibold text-text">
                              {formatTeamMemberRole(team.myRole)}
                            </dd>
                          </div>
                          <div className="flex gap-1">
                            <dt>Thành viên:</dt>
                            <dd className="font-semibold text-text tabular-nums">
                              {team.memberCount}/{team.competition.maxTeamSize}
                            </dd>
                          </div>
                          {team.competition.minUniversities > 1 && (
                            <div className="flex gap-1">
                              <dt>Số trường:</dt>
                              <dd className="font-semibold text-text tabular-nums">
                                {team.universityCount}/{team.competition.minUniversities}
                              </dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Cuộc thi đang mở */}
          <section aria-labelledby="home-competitions-heading" className="flex flex-col gap-4">
            <h2 id="home-competitions-heading" className="text-xl font-semibold text-text">
              Cuộc thi đang mở
            </h2>

            {competitionsState.kind === "loading" ? (
              <LoadingSkeleton variant="card" count={3} label="Đang tải cuộc thi đang mở" />
            ) : competitionsState.kind === "error" ? (
              <ErrorAlert
                title="Không tải được cuộc thi đang mở"
                message="Không thể lấy danh sách cuộc thi vào lúc này."
                hint="Vui lòng bấm Thử lại hoặc mở Cổng thông tin cuộc thi."
                onRetry={retryCompetitions}
              />
            ) : competitionsState.items.length === 0 ? (
              <EmptyState
                title="Hiện chưa có cuộc thi nào đang mở đăng ký"
                description="Quay lại sau hoặc mở Cổng thông tin cuộc thi để xem các cuộc thi khác."
                action={
                  <Link
                    href={{ pathname: "/competitions" }}
                    prefetch={false}
                    className={actionStyles("secondary", "sm")}
                  >
                    Mở Cổng thông tin cuộc thi
                  </Link>
                }
              />
            ) : (
              <>
                <ul className="grid gap-x-14 border-b border-border md:grid-cols-2">
                  {competitionsState.items.slice(0, MAX_HOME_COMPETITIONS).map((item) => {
                    const left = registrationLeft(item.registrationDeadline, nowForCompetitions);
                    return (
                      <li
                        key={item.id}
                        className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 border-t border-border py-4"
                      >
                        <CompetitionLogo
                          id={item.id}
                          title={item.title}
                          bannerUrl={item.bannerUrl}
                          appearance={item.appearance}
                          slug={item.slug}
                        />
                        <div className="min-w-0 text-sm">
                          <h3 className="text-base font-semibold text-text">
                            <Link
                              href={{ pathname: `/competitions/${item.slug}` }}
                              prefetch={false}
                              className="inline-flex min-h-touch items-center underline-offset-4 hover:text-primary hover:underline md:min-h-target"
                            >
                              {item.title}
                            </Link>
                          </h3>
                          <p className="text-muted">
                            {item.organizerUnit.name} ({item.organizerUnit.university.code})
                          </p>
                          <p className="text-text">
                            Hạn đăng ký {formatVietnamDateTime(item.registrationDeadline)}
                          </p>
                          <p
                            className={`mt-1 inline-flex items-center gap-1 font-semibold ${left.soon ? "text-warning" : "text-text"}`}
                          >
                            <Icon name={left.soon ? "alert" : "clock"} />
                            {left.text}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <div>
                  <Link
                    href={{ pathname: "/competitions" }}
                    prefetch={false}
                    className={actionStyles("secondary", "sm")}
                  >
                    Xem tất cả cuộc thi
                  </Link>
                </div>
              </>
            )}
          </section>

          <WorkspaceShortcuts viewer={viewer} title="Không gian làm việc khác" prominent={false} />
        </>
      ) : (
        <WorkspaceShortcuts viewer={viewer} title="Không gian làm việc của bạn" prominent />
      )}
    </div>
  );
}
