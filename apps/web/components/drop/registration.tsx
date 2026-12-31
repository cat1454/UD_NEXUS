"use client";

import { dropRegistrationWindow } from "@ud-nexus/core/drop-registration";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  StatusBadge,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";
import { requestPortalJson as api } from "@/lib/portal/api-client";
import {
  CHAT_HISTORY_CONSENT_LABEL,
  grantChatHistoryConsent,
  isChatHistoryConsentError,
} from "@/lib/portal/chat-history-consent";

import {
  DROP_AXIS_LABELS,
  DROP_FILTER_REASON_MESSAGES,
  DROP_SESSION_STATUS_LABELS,
  DROP_STATEMENT_MAX,
  DROP_STATEMENT_MIN,
  dropCountdownTarget,
  dropSessionBadgeStatus,
  evaluateDraftFilter,
  formatDropClockTimeGmt7,
  formatSessionWhen,
  isUnmatchedAfterMatching,
  visibleDropSessions,
  type DropMyRegistration,
  type DropSessionSummary,
  type DropTeamOption,
} from "./registration-model";
import {
  isStatementReady,
  pickRegistrationBanner,
  registrationSteps,
  statementCounterText,
  type RegistrationBanner,
  type RegistrationBannerTone,
  type RegistrationStep,
} from "./registration-status";
import { withDraft, type RegistrationDraft, type RegistrationDrafts } from "./registration-drafts";
import { SessionCountdown } from "./session-countdown";

const fieldClass =
  "mt-2 block min-h-touch w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base text-text placeholder:text-muted placeholder:opacity-100 enabled:hover:border-primary focus:border-primary disabled:cursor-not-allowed disabled:bg-surface-sunken disabled:text-muted";
const base = "/api/v1/drop-sessions";

export interface RegistrationProps {
  readonly teams: readonly DropTeamOption[];
  readonly competitionNames: Readonly<Record<string, string>>;
  readonly serverNowIso: string;
  readonly initialExtraSession?: DropSessionSummary | null;
  readonly initialTeamId?: string;
  readonly initialCompetitionId?: string;
}

function TrialChip() {
  return (
    <span className="inline-flex items-center gap-1 rounded-sm bg-info-subtle px-2 py-0.5 text-xs font-medium text-info">
      <Icon name="info" className="size-3" />
      Phiên thử
    </span>
  );
}

export function Registration({
  teams,
  competitionNames,
  serverNowIso,
  initialExtraSession = null,
  initialTeamId,
  initialCompetitionId,
}: RegistrationProps) {
  const [sessions, setSessions] = useState<DropSessionSummary[] | undefined>(
    initialExtraSession ? [initialExtraSession] : undefined,
  );
  const [selectedId, setSelectedId] = useState(initialExtraSession?.sessionId ?? "");
  const [pickedByUser, setPickedByUser] = useState(false);
  const [drafts, setDrafts] = useState<RegistrationDrafts>({});
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [latestServerNow, setLatestServerNow] = useState(serverNowIso);

  const offset = useRef<number | null>(null);
  const loadSessions = useCallback(async () => {
    offset.current ??= Date.parse(serverNowIso) - Date.now();
    const query = new URLSearchParams({
      from: new Date(Date.now() + offset.current - 15 * 60_000).toISOString(),
    });
    if (initialCompetitionId) query.set("competitionId", initialCompetitionId);
    return api<DropSessionSummary[]>(`${base}?${query}`);
  }, [initialCompetitionId, serverNowIso]);

  useEffect(() => {
    let alive = true;
    async function read() {
      const result = await loadSessions();
      if (!alive) return;
      if (!result.ok) {
        setError(result.problem.message);
        return;
      }
      setError("");
      const timestamp = Date.parse(result.serverDate ?? "");
      if (Number.isFinite(timestamp)) offset.current = timestamp - Date.now();
      setLatestServerNow(new Date(Date.now() + (offset.current ?? 0)).toISOString());
      const merged = visibleDropSessions(result.data, initialExtraSession).filter(
        (s) => !initialCompetitionId || s.competitionId === initialCompetitionId,
      );
      setSessions(merged);
      setSelectedId((old) => {
        if (merged.some((s) => s.sessionId === old)) return old;
        if (
          initialExtraSession &&
          merged.some((s) => s.sessionId === initialExtraSession.sessionId)
        ) {
          return initialExtraSession.sessionId;
        }
        if (initialCompetitionId) {
          const matchedComp = merged.find((s) => s.competitionId === initialCompetitionId);
          if (matchedComp) return matchedComp.sessionId;
        }
        return (
          merged.find((s) => s.myRegistration !== null)?.sessionId ?? merged[0]?.sessionId ?? ""
        );
      });
    }
    void read();
    const timer = window.setInterval(() => void read(), 15_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [initialCompetitionId, initialExtraSession, loadSessions, retry]);

  const current = sessions?.find((s) => s.sessionId === selectedId);
  const currentCompetitionTitle = current
    ? (current.competitionTitle ??
      competitionNames[current.competitionId] ??
      "Cuộc thi Đại học Đà Nẵng")
    : "";
  const nowMs = Date.parse(latestServerNow);

  return (
    <div className="flex flex-col gap-4 md:gap-6 xl:-mt-8 xl:-mb-8 xl:min-h-[calc(100dvh-4rem)] xl:bg-surface xl:pt-8 xl:pb-8 xl:shadow-[0_0_0_100vmax_var(--color-surface)] xl:[clip-path:inset(0_-100vmax)]">
      <header className="flex flex-col gap-2 border-b border-border pb-3 lg:flex-row lg:items-end lg:justify-between lg:gap-6 lg:pb-5">
        <div className="flex max-w-2xl flex-col gap-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            Phiên ghép đội
          </h1>
          <p className="text-sm text-muted sm:text-base">
            Trò chuyện ẩn danh 8 phút với sinh viên trường khác. Viết sẵn nhận định về đề bài trước
            giờ mở phiên, rồi quay lại trong 2 phút đầu để xác nhận.
          </p>
        </div>
        <nav aria-label="Kết nối của tôi" className="flex flex-wrap gap-2 text-sm">
          <Link
            href={{ pathname: "/saved-connections" }}
            className="inline-flex min-h-touch items-center gap-1.5 rounded-md bg-surface-sunken px-2.5 font-medium text-text transition-colors duration-(--duration-fast) hover:bg-primary-subtle hover:text-primary sm:px-3"
          >
            Kết nối 7 ngày sau phiên
          </Link>
          <Link
            href={{ pathname: "/connections" }}
            className="inline-flex min-h-touch items-center gap-1.5 rounded-md bg-surface-sunken px-2.5 font-medium text-text transition-colors duration-(--duration-fast) hover:bg-primary-subtle hover:text-primary sm:px-3"
          >
            Kết nối từ Bảng tin
          </Link>
        </nav>
      </header>

      {error && (
        <ErrorAlert
          title="Không tải được lịch phiên"
          message={error}
          onRetry={() => setRetry((v) => v + 1)}
        />
      )}

      {!sessions && !error && (
        <LoadingSkeleton variant="card" count={2} label="Đang tải lịch phiên ghép đội" />
      )}

      {sessions?.length === 0 && (
        <EmptyState
          icon="calendar"
          headingLevel={2}
          title="Chưa có phiên ghép đội sắp tới"
          description="Lịch phiên được đăng trên trang của từng cuộc thi. Hãy xem cuộc thi bạn quan tâm rồi quay lại trước giờ mở phiên."
          action={
            <Link href={{ pathname: "/competitions" }} className={actionStyles("primary", "sm")}>
              Xem các cuộc thi
            </Link>
          }
        />
      )}

      {sessions && sessions.length > 0 && (
        <div className="grid gap-6 md:grid-cols-[18rem_minmax(0,1fr)] md:items-start md:gap-8">
          <nav
            aria-label="Phiên sắp tới"
            className="min-w-0 md:pinned-pane md:-ml-1 md:border-r md:border-border md:pr-6 md:pl-1"
          >
            <h2 className="mb-3 text-base font-semibold text-text max-md:sr-only">Phiên sắp tới</h2>
            <ul className="ui-stagger -mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-col md:gap-1.5 md:overflow-visible md:px-0 md:pb-0">
              {sessions.map((s) => {
                const title =
                  s.competitionTitle ??
                  competitionNames[s.competitionId] ??
                  "Cuộc thi Đại học Đà Nẵng";
                const isSelected = selectedId === s.sessionId;
                return (
                  <li key={s.sessionId} className="shrink-0 snap-start max-md:w-52">
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      className={cx(
                        "flex h-full w-full flex-col gap-1.5 text-left transition-colors duration-(--duration-fast)",
                        "max-md:rounded-lg max-md:border max-md:border-border max-md:bg-surface max-md:p-3 max-md:aria-pressed:border-primary max-md:aria-pressed:bg-primary-subtle",
                        "md:rounded-lg md:border-0 md:border-l-[3px] md:border-l-transparent md:px-3.5 md:py-3 md:hover:bg-surface-sunken/70 md:aria-pressed:border-l-primary md:aria-pressed:bg-primary-subtle/70",
                      )}
                      onClick={() => {
                        setSelectedId(s.sessionId);
                        setPickedByUser(true);
                      }}
                    >
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="ui-num text-2xl leading-tight font-semibold text-text">
                          {formatSessionWhen(s.startsAt, nowMs)}
                        </strong>
                        {s.isTrial && <TrialChip />}
                      </span>
                      <span className={cx("text-sm text-muted", !isSelected && "line-clamp-2")}>
                        {title}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <StatusBadge
                          status={dropSessionBadgeStatus(s.status)}
                          label={DROP_SESSION_STATUS_LABELS[s.status] ?? s.status}
                        />
                        {s.myRegistration && (
                          <span className="text-sm font-medium text-text">
                            {s.myRegistration.confirmedAt ? "Bạn đã xác nhận" : "Bạn đã lưu nháp"}
                          </span>
                        )}
                        {!isSelected && drafts[s.sessionId] !== undefined && (
                          <span className="text-sm font-medium text-warning">
                            Có nội dung chưa lưu
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          {current && (
            <Editor
              key={current.sessionId}
              session={current}
              competitionTitle={currentCompetitionTitle}
              serverNowIso={latestServerNow}
              teams={teams.filter((t) => t.competitionId === current.competitionId)}
              initialTeamId={initialTeamId}
              focusOnMount={pickedByUser}
              initialDraft={drafts[current.sessionId]}
              onDraftChange={(draft) =>
                setDrafts((old) => withDraft(old, current.sessionId, draft))
              }
              refreshSessions={() => setRetry((v) => v + 1)}
            />
          )}
        </div>
      )}
    </div>
  );
}

interface EditorProps {
  readonly session: DropSessionSummary;
  readonly competitionTitle: string;
  readonly serverNowIso: string;
  readonly teams: readonly DropTeamOption[];
  readonly initialTeamId?: string;
  /** Người dùng vừa chọn phiên: trên điện thoại cuộn tới biểu mẫu và đặt focus vào tiêu đề. */
  readonly focusOnMount: boolean;
  /** Nội dung viết dở của chính phiên này từ lần mở trước trong trang. */
  readonly initialDraft?: RegistrationDraft;
  readonly onDraftChange: (draft: RegistrationDraft | null) => void;
  readonly refreshSessions: () => void;
}

const BANNER_TONE: Record<RegistrationBannerTone, string> = {
  success: "border-success bg-success-subtle",
  info: "border-info/40 bg-info-subtle",
  warning: "border-warning-strong bg-warning-subtle",
  danger: "border-danger bg-danger-subtle",
  muted: "border-border bg-surface-sunken",
};

const BANNER_TITLE_TONE: Record<RegistrationBannerTone, string> = {
  success: "text-success",
  info: "text-info",
  warning: "text-warning",
  danger: "text-danger",
  muted: "text-text",
};

function StatusBanner({
  banner,
  roomId,
}: {
  readonly banner: RegistrationBanner;
  readonly roomId: string | null;
}) {
  const icon =
    banner.kind === "matching"
      ? "spinner"
      : banner.tone === "success"
        ? "check"
        : banner.tone === "info"
          ? "info"
          : "alert";
  return (
    <div
      role="status"
      className={cx(
        "flex items-start gap-3 rounded-lg border px-4 py-3",
        BANNER_TONE[banner.tone],
        banner.kind === "matched" ? "ui-pop" : "ui-enter",
      )}
    >
      <span className={cx("mt-1", BANNER_TITLE_TONE[banner.tone])}>
        <Icon name={icon} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className={cx("font-semibold", BANNER_TITLE_TONE[banner.tone])}>{banner.title}</p>
        <p className="text-sm text-text">{banner.body}</p>
        {banner.kind === "matched" && roomId && (
          <Link
            href={{ pathname: `/drop/rooms/${roomId}` }}
            className={cx(actionStyles("primary", "sm"), "mt-1 w-fit")}
          >
            Vào phòng thảo luận
          </Link>
        )}
      </div>
    </div>
  );
}

function StepIndicator({ steps }: { readonly steps: readonly RegistrationStep[] }) {
  return (
    <ol aria-label="Các bước đăng ký" className="flex items-center gap-2 text-sm">
      {steps.map((step, index) => (
        <li
          key={step.key}
          aria-current={step.state === "current" ? "step" : undefined}
          className="flex min-w-0 items-center gap-2"
        >
          {index > 0 && (
            <span
              aria-hidden="true"
              className={cx(
                "h-px w-4 shrink-0 sm:w-8",
                step.state === "upcoming" ? "bg-border" : "bg-primary",
              )}
            />
          )}
          <span
            aria-hidden="true"
            className={cx(
              "inline-flex size-6 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition-colors duration-(--duration-base)",
              step.state === "done" && "bg-primary text-white",
              step.state === "current" && "border-2 border-primary bg-surface text-primary",
              step.state === "upcoming" && "border border-border-control bg-surface text-muted",
            )}
          >
            {step.state === "done" ? <Icon name="check" className="size-3.5" /> : index + 1}
          </span>
          <span
            className={cx(
              "truncate",
              step.state === "current" ? "font-semibold text-text" : "text-muted",
              step.state === "upcoming" && "max-sm:sr-only",
            )}
          >
            {step.label}
            {step.state === "done" && <span className="sr-only"> (đã xong)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Editor({
  session: s,
  competitionTitle,
  serverNowIso,
  teams,
  initialTeamId,
  focusOnMount,
  initialDraft,
  onDraftChange,
  refreshSessions,
}: EditorProps) {
  const [mine, setMine] = useState<DropMyRegistration | null | undefined>(
    s.myRegistration ? undefined : null,
  );
  const [team, setTeam] = useState(
    () =>
      initialDraft?.team ??
      (initialTeamId && teams.some((t) => t.id === initialTeamId) ? initialTeamId : ""),
  );
  const [axis, setAxis] = useState(initialDraft?.axis ?? "TECH_DATA");
  const [second, setSecond] = useState(initialDraft?.second ?? "");
  const [statement, setStatement] = useState(initialDraft?.statement ?? "");
  const [busy, setBusy] = useState<"" | "save" | "confirm" | "cancel">("");
  const [consentBusy, setConsentBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [errorDetail, setErrorDetail] = useState<{
    code?: string;
    message: string;
    hint: string;
  } | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [pollTick, setPollTick] = useState(0);

  const router = useRouter();
  const ids = useId();
  const headingId = `${ids}-heading`;
  const statementId = `${ids}-statement`;
  const counterId = `${ids}-counter`;
  const errorsId = `${ids}-errors`;
  const teamHintId = `${ids}-team-hint`;
  const hydratedRef = useRef(false);
  const dirtyRef = useRef(initialDraft !== undefined);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const statementRef = useRef<HTMLTextAreaElement>(null);
  const saveButton = useRef<HTMLButtonElement | null>(null);
  const actions = useRef<HTMLDivElement>(null);
  const navigatedRoomRef = useRef<string | null>(null);

  const url = `${base}/${s.sessionId}/registrations`;
  const shouldPollMine = s.myRegistration !== null || mine !== null;

  useEffect(() => {
    if (!focusOnMount) return;
    // Điện thoại: danh sách phiên nằm trên biểu mẫu, đưa người dùng tới ngay phiên vừa chọn.
    if (!window.matchMedia("(max-width: 767px)").matches) return;
    const heading = headingRef.current;
    if (!heading) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  }, [focusOnMount]);

  function edit(changes: Partial<RegistrationDraft>) {
    const next = { team, axis, second, statement, ...changes };
    dirtyRef.current = true;
    setTeam(next.team);
    setAxis(next.axis);
    setSecond(next.second);
    setStatement(next.statement);
    onDraftChange(next);
  }

  const hydrateFromMine = useCallback((m: DropMyRegistration, force = false) => {
    setMine(m);
    if (force || (!hydratedRef.current && !dirtyRef.current)) {
      setTeam(m.teamId ?? "");
      setAxis(m.strengthAxis ?? m.neededAxis ?? "TECH_DATA");
      setSecond(m.secondaryAxis ?? "");
      setStatement(m.statement);
      hydratedRef.current = true;
      dirtyRef.current = false;
    }
  }, []);

  const syncMine = useCallback(
    async (forceHydrate = false): Promise<DropMyRegistration | null> => {
      const r = await api<DropMyRegistration>(`${url}/me`);
      if (!r.ok) {
        if (r.status === 404) {
          setMine(null);
          return null;
        }
        setErrorDetail({ code: r.problem.code, message: r.problem.message, hint: r.problem.hint });
        return null;
      }
      hydrateFromMine(r.data, forceHydrate);
      if (r.data.roomId && navigatedRoomRef.current !== r.data.roomId) {
        navigatedRoomRef.current = r.data.roomId;
        router.push(`/drop/rooms/${encodeURIComponent(r.data.roomId)}` as Route);
      }
      return r.data;
    },
    [hydrateFromMine, router, url],
  );

  useEffect(() => {
    if (!shouldPollMine) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function read() {
      const r = await api<DropMyRegistration>(`${url}/me`);
      if (!alive) return;
      if (r.ok) {
        hydrateFromMine(r.data, false);
        if (r.data.roomId && navigatedRoomRef.current !== r.data.roomId) {
          navigatedRoomRef.current = r.data.roomId;
          router.push(`/drop/rooms/${encodeURIComponent(r.data.roomId)}` as Route);
          return;
        }
        if (["CLOSED", "CANCELLED", "POSTPONED"].includes(r.data.sessionStatus)) return;
        const interval = r.data.sessionStatus === "SCHEDULED" ? 15_000 : 3_000;
        timer = setTimeout(() => void read(), interval);
      } else if (r.status === 404) {
        setMine(null);
      } else {
        setErrorDetail({ code: r.problem.code, message: r.problem.message, hint: r.problem.hint });
        timer = setTimeout(() => void read(), 5_000);
      }
    }

    void read();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [hydrateFromMine, pollTick, router, shouldPollMine, url]);

  const rawStatus = mine?.sessionStatus ?? s.status;
  const [expiredAt, setExpiredAt] = useState(0);
  const nowMs = Math.max(Date.parse(serverNowIso), expiredAt);
  const registrationWindow = dropRegistrationWindow(
    { status: rawStatus, startsAt: new Date(s.startsAt) },
    new Date(nowMs),
  );
  const effectiveStatus =
    registrationWindow === "COLLECTING"
      ? "COLLECTING"
      : registrationWindow === "DRAFT"
        ? "SCHEDULED"
        : rawStatus;
  const countdown =
    registrationWindow === "CLOSED" ? null : dropCountdownTarget(effectiveStatus, s.startsAt);
  const evaluation = evaluateDraftFilter(statement, s.prompt ?? "", mine);
  const statementReady = isStatementReady(evaluation);
  const selectedTeam = teams.find((t) => t.id === team);
  const canEdit = mine !== undefined && registrationWindow !== "CLOSED";
  const unmatched = isUnmatchedAfterMatching(mine);
  const collectingEndIso = new Date(Date.parse(s.startsAt) + 120_000).toISOString();
  const confirmByText = formatDropClockTimeGmt7(collectingEndIso);
  const serverRejected =
    mine?.filterStatus === "REJECTED" && mine.statement.trim() === statement.trim();
  const errorsVisible = (showErrors || serverRejected) && evaluation.reasons.length > 0;

  const banner = pickRegistrationBanner({
    status: effectiveStatus,
    roomId: mine?.roomId ?? null,
    hasRegistration: mine !== null && mine !== undefined,
    confirmedAtText: mine?.confirmedAt ? formatDropClockTimeGmt7(mine.confirmedAt) : null,
    priorityNextSession: mine?.priorityNextSession ?? false,
    unmatched,
    confirmByText,
    registrationOpen: registrationWindow !== "CLOSED",
  });

  const steps = registrationSteps({
    hasRegistration: mine !== null && mine !== undefined,
    statementStarted: statement.trim() !== "",
    statementReady,
    confirmed: Boolean(mine?.confirmedAt),
  });

  useEffect(() => {
    // Thông báo và trạng thái đăng ký mới có thể đẩy nút xuống dưới thanh điều hướng.
    const button = saveButton.current;
    if (!message || !mine?.registrationId || !button) return;
    if (document.activeElement === document.body) button.focus({ preventScroll: true });
    if (document.activeElement === button) actions.current?.scrollIntoView({ block: "nearest" });
  }, [message, mine?.registrationId, s.myRegistration?.registrationId]);

  function revealErrors() {
    setShowErrors(true);
    statementRef.current?.focus();
  }

  async function save(confirm: boolean, button: HTMLButtonElement) {
    if (busy) return;
    if (evaluation.tooLong || (confirm && !statementReady)) {
      revealErrors();
      return;
    }
    saveButton.current = button;
    setBusy(confirm ? "confirm" : "save");
    setErrorDetail(null);
    setMessage("");
    const body = {
      statement,
      secondaryAxis: second || null,
      confirm,
      ...((mine ? mine.kind === "TEAM" : team) ? { neededAxis: axis } : { strengthAxis: axis }),
    };
    const isUpdate = mine !== null && mine !== undefined;
    const result = await api(
      isUpdate ? `${url}/me` : url,
      isUpdate
        ? { method: "PATCH", body }
        : {
            method: "POST",
            body: {
              ...body,
              ...(team ? { kind: "TEAM", teamId: team } : { kind: "INDIVIDUAL" }),
            },
          },
    );

    if (!result.ok) {
      setBusy("");
      setErrorDetail({
        code: result.problem.code,
        message: result.problem.message,
        hint: result.problem.hint,
      });
      // Khi 422 STATEMENT_REJECTED hoặc 409 CONFLICT, máy chủ vẫn lưu/giữ bản đăng ký.
      // Đọc lại API-49 để chuyển sang PATCH đúng bản nhưng GIỮ NGUYÊN bản nháp đang gõ.
      if (result.status === 422 || result.status === 409) {
        setShowErrors(true);
        const synced = await api<DropMyRegistration>(`${url}/me`);
        if (synced.ok) {
          setMine(synced.data);
          setTeam(synced.data.teamId ?? "");
          setAxis(synced.data.neededAxis ?? synced.data.strengthAxis ?? "TECH_DATA");
          setSecond(synced.data.secondaryAxis ?? "");
          hydratedRef.current = true;
        }
      }
      refreshSessions();
      return;
    }

    dirtyRef.current = false;
    onDraftChange(null);
    setShowErrors(false);
    setMessage(confirm ? "Đã xác nhận tham gia." : "Đã lưu nhận định.");
    // Đọc xong bản đăng ký mới mở lại nút, nếu không lần bấm kế tiếp sẽ tạo trùng (409).
    await syncMine(true);
    setBusy("");
    setPollTick((v) => v + 1);
    refreshSessions();
  }

  async function confirmCancel() {
    if (busy) return;
    setBusy("cancel");
    setErrorDetail(null);
    setMessage("");
    const result = await api(`${url}/me`, { method: "DELETE" });
    setBusy("");
    setCancelOpen(false);
    if (!result.ok) {
      setErrorDetail({
        code: result.problem.code,
        message: result.problem.message,
        hint: result.problem.hint,
      });
      refreshSessions();
      return;
    }
    hydratedRef.current = false;
    dirtyRef.current = false;
    onDraftChange(null);
    setMine(null);
    setStatement("");
    setSecond("");
    setShowErrors(false);
    setMessage("Đã hủy đăng ký phiên này.");
    refreshSessions();
  }

  async function acceptChatHistoryConsent() {
    if (consentBusy) return;
    setConsentBusy(true);
    const result = await grantChatHistoryConsent();
    setConsentBusy(false);
    if (!result.ok) {
      setErrorDetail({
        code: result.problem.code,
        message: result.problem.message,
        hint: result.problem.hint,
      });
      return;
    }
    setErrorDetail(null);
    setMessage(
      "Đã đồng ý lưu lịch sử thảo luận. Bạn có thể bấm Lưu nhận định hoặc Xác nhận tham gia ngay.",
    );
  }

  const axisOptions = Object.entries(DROP_AXIS_LABELS);
  const fieldsLocked = busy !== "";
  const statementDescribedBy = [counterId, errorsVisible ? errorsId : null]
    .filter(Boolean)
    .join(" ");

  return (
    <section aria-labelledby={headingId} className="ui-enter flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 text-sm font-medium text-muted">{competitionTitle}</span>
          {s.isTrial && (
            <>
              <TrialChip />
              <span className="text-sm text-muted">không tính vào thống kê</span>
            </>
          )}
          <StatusBadge
            status={dropSessionBadgeStatus(effectiveStatus)}
            label={DROP_SESSION_STATUS_LABELS[effectiveStatus] ?? effectiveStatus}
            className="ml-auto"
          />
        </div>

        <h2
          ref={headingRef}
          id={headingId}
          tabIndex={-1}
          className="scroll-mt-4 text-lg text-text sm:text-xl"
        >
          {s.prompt ?? "Đề bài tình huống"}
        </h2>
        <p className="text-sm text-muted">
          Mở phiên <strong className="text-text">{formatSessionWhen(s.startsAt, nowMs)}</strong>{" "}
          (GMT+7)
        </p>

        {countdown && (
          <SessionCountdown
            deadlineIso={countdown.deadlineIso}
            serverNowMs={nowMs}
            suffix={effectiveStatus === "COLLECTING" ? "để xác nhận" : "tới giờ mở phiên"}
            spokenLabel={countdown.label}
            onExpire={() => {
              setExpiredAt(Date.parse(countdown.deadlineIso));
              refreshSessions();
              setPollTick((v) => v + 1);
            }}
          />
        )}
      </div>

      {canEdit && <StepIndicator steps={steps} />}

      {banner && <StatusBanner banner={banner} roomId={mine?.roomId ?? null} />}

      {errorDetail && (
        <ErrorAlert
          message={errorDetail.message}
          hint={errorDetail.hint}
          action={
            isChatHistoryConsentError(errorDetail.code) ? (
              <Button
                variant="primary"
                size="sm"
                loading={consentBusy}
                onClick={() => void acceptChatHistoryConsent()}
              >
                {CHAT_HISTORY_CONSENT_LABEL}
              </Button>
            ) : undefined
          }
          onRetry={() => void syncMine(false)}
        />
      )}

      {mine === undefined && (
        <LoadingSkeleton variant="lines" count={4} label="Đang tải bản đăng ký của bạn" />
      )}

      {canEdit && (
        <div className="flex min-w-0 flex-col gap-4">
          <div>
            <label className="block font-medium text-text" htmlFor={`${ids}-team`}>
              Tham gia với tư cách
            </label>
            <select
              id={`${ids}-team`}
              className={fieldClass}
              value={team}
              disabled={mine !== null || fieldsLocked}
              aria-describedby={teamHintId}
              onChange={(e) => edit({ team: e.target.value })}
            >
              <option value="">Cá nhân · phòng 1 với 1</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  Đội {t.name} · còn {t.remainingSlots} chỗ
                </option>
              ))}
            </select>
            <p id={teamHintId} className="mt-1 text-sm text-muted">
              {mine !== null
                ? "Đã đăng ký với tư cách này. Muốn đổi, hãy hủy đăng ký rồi đăng ký lại."
                : selectedTeam
                  ? "Tên đội và trường được giữ kín suốt phiên, chỉ hiện khi cả hai bên cùng đồng ý."
                  : teams.length > 0
                    ? "Chọn đội nếu bạn là Trưởng nhóm đang tìm thêm thành viên."
                    : "Đổi được tới khi bấm Lưu lần đầu."}
            </p>
          </div>

          {/* Số cột theo bề rộng thật của biểu mẫu: thiếu chỗ thì xếp dọc thay vì để hai ô cao thấp lệch nhau. */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] items-end gap-4">
            <label className="flex flex-col font-medium text-text">
              <span>{team ? "Mảng đội đang cần" : "Thế mạnh của bạn"}</span>
              <select
                className={fieldClass}
                value={axis}
                disabled={fieldsLocked}
                onChange={(e) => {
                  const next = e.target.value;
                  edit({ axis: next, second: second === next ? "" : second });
                }}
              >
                {axisOptions.map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col font-medium text-text">
              <span>
                Mảng dự phòng <span className="font-normal text-muted">(tùy chọn)</span>
              </span>
              <select
                className={fieldClass}
                value={second}
                disabled={fieldsLocked}
                onChange={(e) => edit({ second: e.target.value })}
              >
                <option value="">Không chọn</option>
                {axisOptions
                  .filter(([k]) => k !== axis)
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
            </label>
          </div>

          <div>
            <label htmlFor={statementId} className="block font-medium text-text">
              {team ? "Giới thiệu đội" : "Nhận định của bạn"}{" "}
              <span className="font-normal text-muted">
                ({DROP_STATEMENT_MIN}–{DROP_STATEMENT_MAX} ký tự)
              </span>
            </label>
            <textarea
              ref={statementRef}
              id={statementId}
              rows={5}
              className={cx(
                fieldClass,
                "resize-y leading-relaxed",
                (errorsVisible || evaluation.tooLong) && "border-2 border-danger",
              )}
              value={statement}
              readOnly={fieldsLocked}
              aria-invalid={errorsVisible || evaluation.tooLong || undefined}
              aria-describedby={statementDescribedBy}
              placeholder={
                team ? "Đội đang làm gì và cần mảnh ghép nào?" : "Góc nhìn riêng của bạn về đề bài"
              }
              onChange={(e) => edit({ statement: e.target.value })}
            />
            <div className="mt-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-sm">
              <p className="text-muted">
                Người cùng phòng thấy đoạn này cùng {team ? "mảng đội cần" : "thế mạnh"}{" "}
                <strong className="font-medium text-text">{DROP_AXIS_LABELS[axis] ?? axis}</strong>,
                không thấy tên, trường, email hay MSSV.
              </p>
              <p
                id={counterId}
                className={cx(
                  "ml-auto inline-flex shrink-0 items-center gap-1 tabular-nums",
                  evaluation.tooLong
                    ? "font-semibold text-danger"
                    : statementReady
                      ? "font-medium text-success"
                      : "text-muted",
                )}
              >
                {statementReady && <Icon name="check" className="size-3.5" />}
                {statementCounterText(evaluation.count)}
              </p>
            </div>
            {evaluation.tooLong && (
              <p className="mt-1 text-sm text-danger">
                Dài hơn {DROP_STATEMENT_MAX} ký tự. Hãy rút gọn trước khi lưu.
              </p>
            )}
            {errorsVisible && (
              <ul
                id={errorsId}
                className="mt-2 flex flex-col gap-1 rounded-md border border-danger/40 bg-danger-subtle px-3 py-2 text-sm text-danger"
              >
                {evaluation.reasons.map((code) => (
                  <li key={code} className="flex items-start gap-2">
                    <Icon name="alert" className="mt-1" />
                    <span>{DROP_FILTER_REASON_MESSAGES[code] ?? code}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div
            ref={actions}
            className="flex flex-col gap-2 border-t border-border pt-4 max-md:sticky max-md:bottom-[calc(4rem+env(safe-area-inset-bottom))] max-md:z-(--z-sticky) max-md:-mx-4 max-md:bg-surface/95 max-md:px-4 max-md:py-3 max-md:shadow-md max-md:backdrop-blur max-md:scroll-mb-24"
          >
            {message && (
              <p
                role="status"
                className="ui-pop flex items-center gap-2 text-sm font-medium text-success"
              >
                <Icon name="check" />
                {message}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {mine && (
                <Button
                  variant="danger-outline"
                  size="sm"
                  className="mr-auto"
                  aria-disabled={fieldsLocked || undefined}
                  onClick={() => setCancelOpen(true)}
                >
                  Hủy đăng ký
                </Button>
              )}
              <div className="ml-auto flex flex-1 flex-wrap justify-end gap-2 sm:flex-none">
                <Button
                  variant="secondary"
                  loading={busy === "save"}
                  aria-disabled={(fieldsLocked && busy !== "save") || undefined}
                  className="max-sm:flex-1"
                  onClick={(event) => void save(false, event.currentTarget)}
                >
                  {busy === "save" ? "Đang lưu…" : mine ? "Lưu thay đổi" : "Lưu nháp"}
                </Button>
                {effectiveStatus === "COLLECTING" && (
                  <Button
                    variant="cta"
                    loading={busy === "confirm"}
                    aria-disabled={(fieldsLocked && busy !== "confirm") || undefined}
                    className="max-sm:flex-1"
                    onClick={(event) => void save(true, event.currentTarget)}
                  >
                    {busy === "confirm" ? "Đang xác nhận…" : "Xác nhận tham gia"}
                  </Button>
                )}
              </div>
            </div>
            {effectiveStatus === "SCHEDULED" && (
              <p className="text-sm text-muted">
                Xác nhận tham gia từ{" "}
                <strong className="font-medium text-text">
                  {formatDropClockTimeGmt7(s.startsAt)} đến {confirmByText}
                </strong>{" "}
                (GMT+7). Nút xác nhận sẽ hiện ở đây.
              </p>
            )}
            {effectiveStatus === "COLLECTING" && (
              <p className="text-sm text-muted">
                Xác nhận trước <strong className="font-medium text-text">{confirmByText}</strong>{" "}
                (GMT+7).
              </p>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => {
          if (!busy) setCancelOpen(false);
        }}
        onConfirm={() => void confirmCancel()}
        title="Hủy đăng ký phiên này?"
        description="Nhận định và trạng thái xác nhận của bạn cho phiên này sẽ bị xóa. Bạn vẫn có thể đăng ký lại trước khi hết 2 phút đầu."
        confirmLabel="Hủy đăng ký phiên"
        cancelLabel="Giữ lại"
        irreversible
        loading={busy === "cancel"}
      />
    </section>
  );
}
