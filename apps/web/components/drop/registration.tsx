"use client";

import { dropRegistrationWindow } from "@ud-nexus/core/drop-registration";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { ConfirmDialog, CountdownTimer, ErrorAlert, StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { requestPortalJson as api } from "@/lib/portal/api-client";

import {
  DROP_AXIS_LABELS,
  DROP_FILTER_REASON_MESSAGES,
  DROP_SESSION_STATUS_LABELS,
  DROP_STATEMENT_MAX,
  DROP_STATEMENT_MIN,
  dropCountdownTarget,
  evaluateDraftFilter,
  formatDropClockTimeGmt7,
  formatDropTimeGmt7,
  isUnmatchedAfterMatching,
  visibleDropSessions,
  type DropMyRegistration,
  type DropSessionSummary,
  type DropTeamOption,
} from "./registration-model";

const fieldClass =
  "mt-2 block w-full rounded-md border border-border-control bg-surface p-3 text-base text-text focus:border-accent focus:outline-none focus:ring-2 focus:ring-focus-ring/40 disabled:bg-surface-sunken disabled:text-muted";
const base = "/api/v1/drop-sessions";

export interface RegistrationProps {
  readonly teams: readonly DropTeamOption[];
  readonly competitionNames: Readonly<Record<string, string>>;
  readonly serverNowIso: string;
  readonly initialExtraSession?: DropSessionSummary | null;
  readonly initialTeamId?: string;
  readonly initialCompetitionId?: string;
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
    ? (current.competitionTitle ?? competitionNames[current.competitionId] ?? "Cuộc thi ĐHĐN")
    : "";

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-text sm:text-3xl">Phiên ghép đội ẩn danh</h1>
        <p className="max-w-3xl text-sm text-muted sm:text-base">
          Viết sẵn nhận định về đề bài trước giờ mở phiên. Quay lại trong 2 phút đầu để xác nhận
          tham gia; hệ thống ghép bạn theo độ phân kỳ tư duy mà không dùng AI.
        </p>
      </header>

      {error && (
        <ErrorAlert
          title="Không tải được lịch phiên"
          message={error}
          onRetry={() => setRetry((v) => v + 1)}
        />
      )}

      {!sessions && !error && (
        <p role="status" className="text-sm text-muted">
          Đang tải lịch phiên…
        </p>
      )}
      {sessions?.length === 0 && (
        <section className="rounded-xl border border-border bg-surface p-6 text-center">
          <p className="font-medium text-text">Chưa có Phiên ghép đội sắp tới.</p>
          <p className="mt-1 text-sm text-muted">
            Hãy quay lại sau hoặc theo dõi lịch trên trang chi tiết cuộc thi.
          </p>
          <Link
            href={{ pathname: "/competitions" }}
            className={`${actionStyles("secondary", "sm")} mt-4`}
          >
            Xem các cuộc thi
          </Link>
        </section>
      )}

      {sessions && sessions.length > 0 && (
        <div className="grid gap-6 md:grid-cols-[18rem_minmax(0,1fr)]">
          <nav aria-label="Lịch phiên" className="space-y-2">
            {sessions.map((s) => {
              const title =
                s.competitionTitle ?? competitionNames[s.competitionId] ?? "Cuộc thi ĐHĐN";
              const isSelected = selectedId === s.sessionId;
              return (
                <button
                  key={s.sessionId}
                  type="button"
                  aria-pressed={isSelected}
                  className="block w-full rounded-lg border border-border bg-surface p-4 text-left transition-colors hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring aria-pressed:border-accent aria-pressed:bg-surface-sunken"
                  onClick={() => setSelectedId(s.sessionId)}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-sm font-semibold text-text">
                      {formatDropTimeGmt7(s.startsAt)}
                    </strong>
                    {s.isTrial && (
                      <span className="rounded bg-warning-subtle px-2 py-0.5 text-xs font-medium text-warning">
                        Phiên thử
                      </span>
                    )}
                  </div>
                  <span className="mt-1 block text-xs font-medium text-muted">{title}</span>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <StatusBadge
                      status={s.status}
                      label={DROP_SESSION_STATUS_LABELS[s.status] ?? s.status}
                    />
                    {s.myRegistration && (
                      <span className="text-xs font-medium text-text">
                        {s.myRegistration.confirmedAt ? "Đã xác nhận" : "Đã lưu nháp"}
                      </span>
                    )}
                  </div>
                  {s.prompt && (
                    <span className="mt-2 line-clamp-2 block text-xs text-muted">{s.prompt}</span>
                  )}
                </button>
              );
            })}
          </nav>

          {current && (
            <Editor
              key={current.sessionId}
              session={current}
              competitionTitle={currentCompetitionTitle}
              serverNowIso={latestServerNow}
              teams={teams.filter((t) => t.competitionId === current.competitionId)}
              initialTeamId={initialTeamId}
              refreshSessions={() => setRetry((v) => v + 1)}
            />
          )}
        </div>
      )}
    </main>
  );
}

interface EditorProps {
  readonly session: DropSessionSummary;
  readonly competitionTitle: string;
  readonly serverNowIso: string;
  readonly teams: readonly DropTeamOption[];
  readonly initialTeamId?: string;
  readonly refreshSessions: () => void;
}

function Editor({
  session: s,
  competitionTitle,
  serverNowIso,
  teams,
  initialTeamId,
  refreshSessions,
}: EditorProps) {
  const [mine, setMine] = useState<DropMyRegistration | null | undefined>(
    s.myRegistration ? undefined : null,
  );
  const [team, setTeam] = useState(() =>
    initialTeamId && teams.some((t) => t.id === initialTeamId) ? initialTeamId : "",
  );
  const [axis, setAxis] = useState("TECH_DATA");
  const [second, setSecond] = useState("");
  const [statement, setStatement] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [errorDetail, setErrorDetail] = useState<{ message: string; hint: string } | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [pollTick, setPollTick] = useState(0);

  const router = useRouter();
  const hydratedRef = useRef(false);
  const dirtyRef = useRef(false);
  const saveButton = useRef<HTMLButtonElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const navigatedRoomRef = useRef<string | null>(null);

  const url = `${base}/${s.sessionId}/registrations`;
  const shouldPollMine = s.myRegistration !== null || mine !== null;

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
        setErrorDetail({ message: r.problem.message, hint: r.problem.hint });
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
        setErrorDetail({ message: r.problem.message, hint: r.problem.hint });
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
  const selectedTeam = teams.find((t) => t.id === team);
  const canEdit = mine !== undefined && registrationWindow !== "CLOSED";
  const unmatched = isUnmatchedAfterMatching(mine);

  useEffect(() => {
    // Thông báo và trạng thái đăng ký mới có thể đẩy nút xuống dưới thanh điều hướng.
    const button = saveButton.current;
    if (!message || !mine?.registrationId || !button) return;
    if (document.activeElement === document.body) button.focus({ preventScroll: true });
    if (document.activeElement === button) actions.current?.scrollIntoView({ block: "nearest" });
  }, [message, mine?.registrationId, s.myRegistration?.registrationId]);

  async function save(confirm: boolean, button: HTMLButtonElement) {
    if (busy || evaluation.tooLong) return;
    saveButton.current = button;
    setBusy(true);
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
    setBusy(false);

    if (!result.ok) {
      setErrorDetail({ message: result.problem.message, hint: result.problem.hint });
      // Khi 422 STATEMENT_REJECTED hoặc 409 CONFLICT, máy chủ vẫn lưu/giữ bản đăng ký.
      // Đọc lại API-49 để chuyển sang PATCH đúng bản nhưng GIỮ NGUYÊN bản nháp đang gõ.
      if (result.status === 422 || result.status === 409) {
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
    setMessage(
      confirm
        ? "Đã xác nhận tham gia phiên ghép đội. Chờ hệ thống mở phòng khi hết 2 phút đầu."
        : "Đã lưu nhận định. Hãy quay lại trong 2 phút đầu để xác nhận tham gia.",
    );
    await syncMine(true);
    setPollTick((v) => v + 1);
    refreshSessions();
  }

  async function confirmCancel() {
    if (busy) return;
    setBusy(true);
    setErrorDetail(null);
    setMessage("");
    const result = await api(`${url}/me`, { method: "DELETE" });
    setBusy(false);
    setCancelOpen(false);
    if (!result.ok) {
      setErrorDetail({ message: result.problem.message, hint: result.problem.hint });
      refreshSessions();
      return;
    }
    hydratedRef.current = false;
    dirtyRef.current = false;
    setMine(null);
    setStatement("");
    setSecond("");
    setMessage("Đã hủy đăng ký phiên này.");
    refreshSessions();
  }

  const axisOptions = Object.entries(DROP_AXIS_LABELS);
  const collectingEndIso = new Date(Date.parse(s.startsAt) + 120_000).toISOString();

  return (
    <section className="min-w-0 space-y-5 rounded-xl border border-border bg-surface p-5 shadow-sm">
      <div className="space-y-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-surface-sunken px-2.5 py-1 text-xs font-semibold text-text">
              {competitionTitle}
            </span>
            {s.isTrial && (
              <span className="rounded-md bg-warning-subtle px-2.5 py-1 text-xs font-semibold text-warning">
                Phiên thử (không tính vào thống kê)
              </span>
            )}
          </div>
          <StatusBadge
            status={effectiveStatus}
            label={DROP_SESSION_STATUS_LABELS[effectiveStatus] ?? effectiveStatus}
          />
        </div>

        <div>
          <h2 className="text-lg font-semibold text-text sm:text-xl">
            {s.prompt ?? "Đề bài tình huống"}
          </h2>
          <p className="mt-1 text-sm text-muted">
            Mở phiên: <strong>{formatDropTimeGmt7(s.startsAt)}</strong> · Hạn sửa &amp; xác nhận:{" "}
            <strong>{formatDropClockTimeGmt7(collectingEndIso)} (GMT+7)</strong>
          </p>
        </div>

        {countdown && (
          <CountdownTimer
            deadline={countdown.deadlineIso}
            serverTime={nowMs}
            mode="session"
            label={countdown.label}
            focusable
            warningThresholdSeconds={300}
            criticalThresholdSeconds={60}
            onExpire={() => {
              setExpiredAt(Date.parse(countdown.deadlineIso));
              refreshSessions();
              setPollTick((v) => v + 1);
            }}
          />
        )}
      </div>

      {mine?.roomId && (
        <div className="rounded-lg border border-success bg-success-subtle p-4" role="status">
          <p className="font-semibold text-success">Đã ghép phòng thành công!</p>
          <p className="mt-1 text-sm text-text">
            Hệ thống đang chuyển bạn vào phòng thảo luận 8 phút. Nếu chưa tự chuyển, bấm nút dưới.
          </p>
          <Link
            href={{ pathname: `/drop/rooms/${mine.roomId}` }}
            className={`${actionStyles("primary", "sm")} mt-3`}
          >
            Vào phòng thảo luận ngay
          </Link>
        </div>
      )}

      {effectiveStatus === "MATCHING" && (
        <div
          className="rounded-lg border border-warning-strong bg-warning-subtle p-4"
          role="status"
        >
          <p className="font-semibold text-warning">Đang ghép phòng…</p>
          <p className="mt-1 text-sm text-text">
            Thường mất dưới 30 giây. Giữ nguyên màn hình để vào phòng tự động.
          </p>
        </div>
      )}

      {effectiveStatus === "POSTPONED" && (
        <div className="rounded-lg border border-danger bg-danger-subtle p-4" role="status">
          <p className="font-semibold text-danger">Phiên tạm hoãn do chưa đủ phòng ghép</p>
          <p className="mt-1 text-sm text-text">
            {mine?.priorityNextSession
              ? "Bạn được ưu tiên ở phiên tiếp theo."
              : "Bạn có thể đăng ký phiên kế tiếp của cuộc thi."}
          </p>
        </div>
      )}

      {unmatched && (
        <div className="rounded-lg border border-border bg-surface-sunken p-4" role="status">
          <p className="font-semibold text-text">Chưa ghép được phòng trong phiên này</p>
          <p className="mt-1 text-sm text-muted">
            {mine?.priorityNextSession
              ? "Bạn được ưu tiên ở phiên sau (đợt bổ sung hoặc phiên kế tiếp)."
              : "Hãy quay lại ở phiên kế tiếp để tiếp tục ghép đội."}
          </p>
        </div>
      )}

      {mine?.confirmedAt && registrationWindow !== "CLOSED" && (
        <p
          role="status"
          className="rounded-md bg-success-subtle px-3 py-2 text-sm font-medium text-success"
        >
          Đã xác nhận tham gia lúc {formatDropClockTimeGmt7(mine.confirmedAt)} (GMT+7).
        </p>
      )}

      {mine?.priorityNextSession && !unmatched && effectiveStatus !== "POSTPONED" && (
        <p
          role="status"
          className="rounded-md bg-info-subtle px-3 py-2 text-sm font-medium text-info"
        >
          Bạn đang có cờ ưu tiên cho phiên này.
        </p>
      )}

      {message && (
        <p
          role="status"
          className="rounded-md border border-border bg-surface-sunken px-3 py-2 text-sm text-text"
        >
          {message}
        </p>
      )}

      {errorDetail && (
        <ErrorAlert
          message={errorDetail.message}
          hint={errorDetail.hint}
          onRetry={() => void syncMine(false)}
        />
      )}

      {mine === undefined && (
        <p role="status" className="text-sm text-muted">
          Đang tải bản đăng ký của bạn…
        </p>
      )}

      {canEdit && (
        <fieldset disabled={busy} className="grid min-w-0 gap-4">
          <legend className="sr-only">Biểu mẫu đăng ký Phiên ghép đội</legend>

          <label className="block text-sm font-medium text-text">
            Tham gia với tư cách
            <select
              className={fieldClass}
              value={team}
              disabled={mine !== null}
              onChange={(e) => {
                dirtyRef.current = true;
                setTeam(e.target.value);
              }}
            >
              <option value="">Cá nhân (phòng 1 vs 1)</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  Đội: {t.name} (còn {t.remainingSlots} chỗ)
                </option>
              ))}
            </select>
            {selectedTeam && (
              <span className="mt-1 block text-xs text-muted">
                Tên đội và trường sẽ được giữ ẩn danh suốt phiên; chỉ hiện khi cả hai bên cùng đồng
                ý nhận ứng viên.
              </span>
            )}
          </label>

          <div className="grid gap-3 lg:grid-cols-2">
            <label className="block text-sm font-medium text-text">
              {team ? "Mảng đội đang cần" : "Thế mạnh của bạn"}
              <select
                className={fieldClass}
                value={axis}
                onChange={(e) => {
                  const next = e.target.value;
                  dirtyRef.current = true;
                  setAxis(next);
                  if (second === next) setSecond("");
                }}
              >
                {axisOptions.map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-sm font-medium text-text">
              Mảng dự phòng (tùy chọn)
              <select
                className={fieldClass}
                value={second}
                onChange={(e) => {
                  dirtyRef.current = true;
                  setSecond(e.target.value);
                }}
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

          <label className="block text-sm font-medium text-text">
            {team
              ? `Giới thiệu đội (${DROP_STATEMENT_MIN}–${DROP_STATEMENT_MAX} ký tự)`
              : `Nhận định của bạn (${DROP_STATEMENT_MIN}–${DROP_STATEMENT_MAX} ký tự)`}
            <textarea
              rows={4}
              className={fieldClass}
              value={statement}
              aria-describedby="drop-statement-review"
              placeholder={
                team
                  ? "Mô tả ngắn gọn đội đang làm gì và cần mảnh ghép nào…"
                  : "Chia sẻ góc nhìn riêng của bạn về đề bài (không ghi tên, trường, SĐT hoặc link cá nhân)…"
              }
              onChange={(e) => {
                dirtyRef.current = true;
                setStatement(e.target.value);
              }}
            />
          </label>

          <div
            id="drop-statement-review"
            aria-live="polite"
            className="space-y-2 rounded-lg border border-border bg-surface-sunken p-3 text-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-text">
                {evaluation.count}/{DROP_STATEMENT_MAX} ký tự
              </span>
              <span
                className={
                  evaluation.clientStatus === "ACCEPTED"
                    ? "text-xs font-semibold text-success"
                    : "text-xs font-semibold text-warning"
                }
              >
                {evaluation.tooLong
                  ? "Quá độ dài cho phép"
                  : evaluation.clientStatus === "ACCEPTED"
                    ? "Đạt kiểm tra sơ bộ"
                    : "Cần chỉnh sửa trước khi xác nhận"}
              </span>
            </div>
            {evaluation.tooLong && (
              <p className="text-danger">
                Hãy rút ngắn nhận định xuống tối đa {DROP_STATEMENT_MAX} ký tự.
              </p>
            )}
            {evaluation.reasons.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-warning">
                {evaluation.reasons.map((code) => (
                  <li key={code}>{DROP_FILTER_REASON_MESSAGES[code] ?? code}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-border bg-surface p-3 text-xs text-muted">
            <strong className="text-text">Người cùng phòng sẽ thấy:</strong> Bí danh ngẫu nhiên ·{" "}
            {team ? "Mảng cần tìm" : "Thế mạnh"}:{" "}
            <strong className="text-text">{DROP_AXIS_LABELS[axis] ?? axis}</strong> ·{" "}
            {team ? "Giới thiệu đội" : "Nhận định"}. <strong className="text-text">Không</strong>{" "}
            hiển thị họ tên, trường, email hay MSSV.
          </div>

          <div ref={actions} className="flex flex-wrap items-center gap-2 pt-1 max-md:scroll-mb-24">
            <button
              type="button"
              className={actionStyles("secondary")}
              disabled={busy || evaluation.tooLong}
              onClick={(event) => void save(false, event.currentTarget)}
            >
              {mine ? "Lưu thay đổi" : "Lưu nhận định"}
            </button>
            {effectiveStatus === "COLLECTING" && (
              <button
                type="button"
                className={actionStyles("primary")}
                disabled={busy || evaluation.tooLong || evaluation.reasons.length > 0}
                onClick={(event) => void save(true, event.currentTarget)}
              >
                Xác nhận tham gia
              </button>
            )}
            {mine && (
              <button
                type="button"
                className={actionStyles("secondary")}
                disabled={busy}
                onClick={() => setCancelOpen(true)}
              >
                Hủy đăng ký
              </button>
            )}
          </div>
        </fieldset>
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
        loading={busy}
      />
    </section>
  );
}
