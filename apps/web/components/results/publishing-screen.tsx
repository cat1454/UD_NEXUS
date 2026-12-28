"use client";
// Màn hình SC-29 (T-184): tổng hợp và công bố kết quả hai lớp cho BTC (API-101..104).
// Backend là nguồn sự thật cho thứ hạng, cờ đồng điểm và trạng thái công bố; màn hình chỉ nhập quyết định
// của BTC, lưu Dự thảo, xem trước và gửi lệnh công bố kèm Idempotency-Key.
import type { Route } from "next";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";

import {
  Button,
  ConfirmDialog,
  EmptyState,
  ActionError,
  ErrorAlert,
  LoadingSkeleton,
  NotFoundState,
  StatusBadge,
  UnsavedChangesGuard,
} from "@/components/ui";

import { actionStyles } from "@/components/ui/action-styles";

import { AwardPhotos } from "./award-photos";
import { CouncilPanel } from "./council-panel";
import { ExtraAwards } from "./extra-awards";
import { PreviewPanels, RankingTable, TieSection } from "./publishing-parts";
import {
  CSRF_HEADER,
  IDEMPOTENCY_HEADER,
  NETWORK_PROBLEM,
  SCORES_NOT_FINALIZED,
  SESSION_API_PATH,
  checkSchedule,
  classifyLoad,
  classifyPublish,
  classifySave,
  buildBoard,
  countTeams,
  draftExceptions,
  draftRowsFrom,
  formatVietnamTime,
  previewPath,
  previewResponseSchema,
  EMPTY_DRAFT,
  publishPath,
  rankingsApiSchema,
  rankingsPath,
  resolveAttempt,
  resultsPath,
  saveRequestBody,
  tieDraftsFrom,
  toVietnamInput,
  validateDraft,
  type CouncilSummary,
  type DraftRow,
  type Loaded,
  type PreviewResponse,
  type Problem,
  type PublishAttempt,
  type RankingsResponse,
  type ResultsStatus,
  type TieDraft,
} from "./publishing-logic";

type PreviewState =
  | { readonly kind: "idle" }
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly data: PreviewResponse }
  | { readonly kind: "error"; readonly problem: Problem };

type PublishMode = "now" | "schedule";

interface Snapshot {
  readonly council: CouncilSummary | undefined;
  readonly data: RankingsResponse;
  readonly preview: PreviewResponse;
  readonly csrfToken: string;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function loadSnapshot(roundId: string, signal: AbortSignal): Promise<Loaded<Snapshot>> {
  const init = { credentials: "same-origin", cache: "no-store", signal } as const;
  // API-101 cho thứ hạng, API-103 cho bản Dự thảo đã lưu (nếu có) để tải lại lựa chọn của BTC.
  const [rankingsResponse, previewResponse, sessionResponse] = await Promise.all([
    fetch(rankingsPath(roundId), init),
    fetch(previewPath(roundId), init),
    fetch(SESSION_API_PATH, init),
  ]);
  const rankings = classifyLoad(
    rankingsResponse.status,
    await readJson(rankingsResponse),
    rankingsApiSchema,
  );
  if (rankings.kind !== "ok") return rankings;
  const preview = classifyLoad(
    previewResponse.status,
    await readJson(previewResponse),
    previewResponseSchema,
  );
  if (preview.kind !== "ok") return preview;
  const session = await readJson(sessionResponse);
  const csrfToken =
    sessionResponse.status === 200 &&
    typeof session === "object" &&
    session !== null &&
    "csrfToken" in session &&
    typeof session.csrfToken === "string"
      ? session.csrfToken
      : "";
  return {
    kind: "ok",
    data: {
      council: rankings.data.council,
      data: buildBoard(rankings.data, preview.data),
      preview: preview.data,
      csrfToken,
    },
  };
}

export interface PublishingScreenProps {
  readonly competitionId: string;
  readonly roundId: string | null;
  /** `false` khi người xem là Cộng tác viên: lập được dự thảo, không công bố hay hủy lịch (API-104). */
  readonly canPublish?: boolean;
}

export function PublishingScreen({
  competitionId,
  roundId,
  canPublish = true,
}: PublishingScreenProps) {
  const [load, setLoad] = useState<Loaded<Snapshot> | { readonly kind: "loading" }>({
    kind: "loading",
  });
  const [attemptNo, setAttemptNo] = useState(0);

  useEffect(() => {
    if (roundId === null) return;
    const controller = new AbortController();
    loadSnapshot(roundId, controller.signal)
      .then(setLoad)
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setLoad({ kind: "error", problem: NETWORK_PROBLEM });
      });
    return () => controller.abort();
  }, [roundId, attemptNo]);

  if (roundId === null) {
    return (
      <div className="flex flex-col gap-5">
        <h1 className="text-2xl font-semibold text-text">Công bố kết quả</h1>
        <EmptyState
          headingLevel={2}
          title="Chưa chọn vòng thi"
          description="Mở màn hình này từ danh sách vòng thi của cuộc thi để tổng hợp và công bố kết quả."
          action={
            <Link
              href={`/organizer/competitions/${encodeURIComponent(competitionId)}` as Route}
              className={actionStyles("secondary")}
            >
              Đến danh sách vòng thi
            </Link>
          }
        />
      </div>
    );
  }
  if (load.kind === "loading") {
    return <LoadingSkeleton variant="table" label="Đang tải bảng xếp hạng" />;
  }
  if (load.kind === "not-found") return <NotFoundState />;
  if (load.kind === "unauthenticated") {
    return (
      <ErrorAlert
        message="Phiên đăng nhập đã hết hạn."
        hint="Đăng nhập lại để xem kết quả của vòng thi."
      />
    );
  }
  if (load.kind === "error") {
    return (
      <>
        <ErrorAlert
          title="Chưa lấy được bảng xếp hạng"
          message={load.problem.message}
          hint={load.problem.hint}
          correlationId={load.problem.correlationId}
          onRetry={() => {
            setLoad({ kind: "loading" });
            setAttemptNo((value) => value + 1);
          }}
        />
        {/* Kết quả đã công bố vẫn thêm ảnh và giải phụ được dù bảng điểm có vấn đề. */}
        <AwardPhotos roundId={roundId} />
        <ExtraAwards roundId={roundId} canGrant={canPublish} />
      </>
    );
  }
  return (
    <PublishingBoard
      competitionId={competitionId}
      roundId={roundId}
      snapshot={load.data}
      canPublish={canPublish}
    />
  );
}

function PublishingBoard({
  competitionId,
  roundId,
  snapshot,
  canPublish,
}: {
  readonly competitionId: string;
  readonly roundId: string;
  readonly snapshot: Snapshot;
  readonly canPublish: boolean;
}) {
  const { data, csrfToken } = snapshot;
  const council = snapshot.council;
  const [reason, setReason] = useState(council?.reason ?? "");
  const [count, setCount] = useState("1");
  const [isStale, setIsStale] = useState(data.isStale);
  const [rows, setRows] = useState<Readonly<Record<string, DraftRow>>>(() => draftRowsFrom(data));
  const [ties, setTies] = useState<readonly TieDraft[]>(() => tieDraftsFrom(data));
  const initialSchedule =
    snapshot.preview.publishAt === undefined
      ? (council?.scheduledAt ?? null)
      : snapshot.preview.publishAt;
  const initialPublication =
    snapshot.preview.publishedAt === undefined
      ? (council?.publishedAt ?? null)
      : snapshot.preview.publishedAt;
  const [status, setStatus] = useState<ResultsStatus | "UNKNOWN">(
    initialPublication ? "PUBLISHED" : initialSchedule ? "SCHEDULED" : data.resultsStatus,
  );
  const [publishAt, setPublishAt] = useState<string | null>(initialSchedule);
  const [publishedAt, setPublishedAt] = useState<string | null>(initialPublication);
  const [savedBody, setSavedBody] = useState<string | null>(() =>
    data.resultsStatus === "NONE"
      ? null
      : saveRequestBody(data, draftRowsFrom(data), tieDraftsFrom(data)),
  );
  const [showErrors, setShowErrors] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveProblem, setSaveProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState>(() =>
    data.resultsStatus === "STAGED" ? { kind: "ready", data: snapshot.preview } : { kind: "idle" },
  );
  const [mode, setMode] = useState<PublishMode>("now");
  const [isReloading, setIsReloading] = useState(false);
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const [scheduleValue, setScheduleValue] = useState("");
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishProblem, setPublishProblem] = useState<Problem | null>(null);
  const attemptRef = useRef<PublishAttempt | null>(null);
  const isBusyRef = useRef(false);

  const names = useMemo(
    () => Object.fromEntries(data.rankings.map((item) => [item.teamId, item.teamName])),
    [data.rankings],
  );
  const errors = useMemo(() => validateDraft(data, rows, ties), [data, rows, ties]);
  const currentBody = useMemo(() => saveRequestBody(data, rows, ties), [data, rows, ties]);
  const isDirty =
    savedBody === null || currentBody !== savedBody || reason !== (council?.reason ?? "");
  // Vòng chưa có Dự thảo thì `isDirty` luôn đúng; chỉ tính là đang soạn khi đã đổi khác giá trị ban đầu.
  const hasUnsavedEdits =
    isDirty &&
    (status !== "NONE" ||
      currentBody !== saveRequestBody(data, draftRowsFrom(data), tieDraftsFrom(data)) ||
      !!reason);
  const order = data.rankings.slice().sort((a, b) => {
    const tie = ties.find((t) => t.teamIds.includes(a.teamId) && t.teamIds.includes(b.teamId));
    return (
      a.rank - b.rank ||
      (tie ? tie.orderedTeamIds.indexOf(a.teamId) - tie.orderedTeamIds.indexOf(b.teamId) : 0)
    );
  });
  const hasSelected = order.some((r) =>
    ["ADVANCED", "AWARDED"].includes(rows[r.teamId]?.outcome ?? ""),
  );
  const exceptionIds = council ? draftExceptions(order, rows) : [];
  const exception = exceptionIds.length > 0;
  const frozen = council?.state === "PENDING_APPROVAL" || council?.state === "APPROVED";
  const isLocked = status === "UNKNOWN" || status === "PUBLISHED" || status === "SCHEDULED";
  const hasErrors = Object.keys(errors).length > 0;

  const loadPreview = useCallback(async () => {
    setPreview({ kind: "loading" });
    try {
      const response = await fetch(previewPath(roundId), {
        credentials: "same-origin",
        cache: "no-store",
      });
      const result = classifyLoad(response.status, await readJson(response), previewResponseSchema);
      if (result.kind === "ok") setPreview({ kind: "ready", data: result.data });
      else if (result.kind === "error") setPreview({ kind: "error", problem: result.problem });
      else setPreview({ kind: "error", problem: NETWORK_PROBLEM });
    } catch {
      setPreview({ kind: "error", problem: NETWORK_PROBLEM });
    }
  }, [roundId]);

  async function saveDraft() {
    if (isBusyRef.current || isLocked) return;
    setShowErrors(true);
    setNotice(null);
    if (council && ((exception && !reason.trim()) || (!council.final && !hasSelected))) {
      setSaveProblem({
        hint: "Kiểm tra lựa chọn của từng đội trước khi lưu.",
        message: exception ? "Nhập giải trình xét chọn." : "Chọn ít nhất một đội đi tiếp.",
      });
      return;
    }
    if (hasErrors || frozen) return;
    isBusyRef.current = true;
    setIsSaving(true);
    setSaveProblem(null);
    try {
      const response = await fetch(resultsPath(roundId), {
        method: "PUT",
        credentials: "same-origin",
        headers: { "content-type": "application/json", [CSRF_HEADER]: csrfToken },
        body: council
          ? JSON.stringify({
              ...JSON.parse(currentBody),
              councilReason: reason.trim() || null,
              councilVersion: council.version,
            })
          : currentBody,
      });
      const outcome = classifySave(response.status, await readJson(response));
      if (outcome.kind === "saved") {
        if (council) {
          // Đã lưu xong: tắt phần nhắc trước khi tải lại.
          flushSync(() => setIsReloading(true));
          window.location.reload();
          return;
        }
        setSavedBody(currentBody);
        setStatus("STAGED");
        setIsStale(false);
        attemptRef.current = null;
        setNotice("Đã lưu Kết quả Dự thảo. Sinh viên chưa nhìn thấy.");
        void loadPreview();
      } else if (outcome.kind === "already-published") {
        setStatus("PUBLISHED");
        attemptRef.current = null;
        setPublishProblem(outcome.problem);
      } else if (outcome.kind === "unauthenticated") {
        setSaveProblem({
          message: "Phiên đăng nhập đã hết hạn.",
          hint: "Đăng nhập lại; các lựa chọn chưa lưu sẽ mất khi tải lại trang.",
        });
      } else {
        setSaveProblem(outcome.problem);
      }
    } catch {
      setSaveProblem(NETWORK_PROBLEM);
    } finally {
      isBusyRef.current = false;
      setIsSaving(false);
    }
  }

  function openConfirm() {
    setPublishProblem(null);
    if (mode === "schedule") {
      const check = checkSchedule(scheduleValue, new Date());
      if (check.kind === "invalid") {
        setScheduleError(check.message);
        return;
      }
    }
    setScheduleError(null);
    setIsDialogOpen(true);
  }

  async function publish() {
    if (isBusyRef.current) return;
    const check = mode === "schedule" ? checkSchedule(scheduleValue, new Date()) : null;
    if (check?.kind === "invalid") {
      setScheduleError(check.message);
      setIsDialogOpen(false);
      return;
    }
    const at = check?.kind === "ok" ? check.publishAt : null;
    // Thử lại đúng thao tác cũ thì giữ khóa; đổi chế độ hoặc giờ hẹn thì cấp khóa mới.
    const attempt = resolveAttempt(attemptRef.current, at, () => crypto.randomUUID());
    attemptRef.current = attempt;
    isBusyRef.current = true;
    setIsPublishing(true);
    setNotice(null);
    setPublishProblem(null);
    try {
      const response = await fetch(publishPath(roundId), {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          [CSRF_HEADER]: csrfToken,
          [IDEMPOTENCY_HEADER]: attempt.key,
        },
        body: JSON.stringify(at === null ? {} : { publishAt: at }),
      });
      const outcome = classifyPublish(response.status, await readJson(response), roundId);
      if (outcome.kind === "published") {
        setStatus("PUBLISHED");
        setPublishedAt(outcome.publishedAt);
        attemptRef.current = null;
        setNotice("Đã công bố kết quả. Không thể hoàn tác.");
      } else if (outcome.kind === "scheduled") {
        setStatus("SCHEDULED");
        setPublishAt(outcome.publishAt);
        attemptRef.current = null;
        setNotice("Đã hẹn giờ công bố. Kết quả vẫn ở Dự thảo cho tới thời điểm đó.");
      } else if (outcome.kind === "already-published") {
        setStatus("PUBLISHED");
        attemptRef.current = null;
        setPublishProblem(outcome.problem);
      } else if (outcome.kind === "scores-not-finalized") {
        // Vẫn STAGED; chặn công bố tới khi BTC khóa lại bảng điểm và lưu lại Dự thảo.
        setIsStale(true);
        attemptRef.current = null;
        setPublishProblem(outcome.problem);
      } else if (outcome.kind === "unauthenticated") {
        setPublishProblem({
          message: "Phiên đăng nhập đã hết hạn.",
          hint: "Đăng nhập lại rồi bấm Thử lại; thao tác chưa được thực hiện.",
        });
      } else {
        if (outcome.kind === "unknown") setStatus("UNKNOWN");
        setPublishProblem(outcome.problem);
      }
    } catch {
      setStatus("UNKNOWN");
      setPublishProblem(NETWORK_PROBLEM);
    } finally {
      isBusyRef.current = false;
      setIsPublishing(false);
      setIsDialogOpen(false);
    }
  }

  async function cancelSchedule() {
    if (!csrfToken || isBusyRef.current) return;
    setIsCancelOpen(false);
    isBusyRef.current = true;
    setIsPublishing(true);
    setNotice(null);
    setPublishProblem(null);
    try {
      const response = await fetch(publishPath(roundId), {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", [CSRF_HEADER]: csrfToken },
        body: JSON.stringify({ cancelSchedule: true }),
      });
      const body = await readJson(response);
      if (
        response.ok &&
        typeof body === "object" &&
        body !== null &&
        "status" in body &&
        body.status === "CANCELLED" &&
        "roundId" in body &&
        body.roundId === roundId
      ) {
        setStatus("STAGED");
        setPublishAt(null);
        setNotice("Đã hủy lịch. Kết quả vẫn ở Dự thảo.");
      } else {
        const outcome = classifyPublish(response.status, body, roundId);
        if (outcome.kind === "already-published") setStatus("PUBLISHED");
        if ("problem" in outcome) setPublishProblem(outcome.problem);
        else setPublishProblem(NETWORK_PROBLEM);
      }
    } catch {
      setPublishProblem(NETWORK_PROBLEM);
    } finally {
      isBusyRef.current = false;
      setIsPublishing(false);
    }
  }

  function changeRow(teamId: string, patch: Partial<DraftRow>) {
    setNotice(null);
    setRows((current) => {
      const previous = current[teamId] ?? EMPTY_DRAFT;
      return { ...current, [teamId]: { ...previous, ...patch } };
    });
  }

  function changeTie(index: number, next: TieDraft) {
    setNotice(null);
    setTies((current) => current.map((tie, i) => (i === index ? next : tie)));
  }

  if (data.rankings.length === 0) {
    return (
      <EmptyState
        title="Chưa có đội nào để xếp hạng"
        description="Vòng thi này chưa có bảng điểm đã khóa nào. Nhắc Giám khảo hoàn tất rồi quay lại."
      />
    );
  }

  const teamCount = countTeams(data);
  const publishBlockedReason =
    council && !council.valid
      ? "Cần Trưởng Ban giám khảo xác nhận dự thảo hiện tại."
      : isLocked
        ? null
        : savedBody === null
          ? "Lưu Kết quả Dự thảo trước khi công bố."
          : isDirty
            ? "Có thay đổi chưa lưu. Lưu Dự thảo trước khi công bố."
            : isStale
              ? "Điểm của vòng chưa chốt nên chưa thể công bố. Khóa lại các bảng điểm đã mở rồi lưu lại Dự thảo."
              : null;
  const confirmWhen =
    mode === "schedule" && scheduleValue !== ""
      ? (() => {
          const check = checkSchedule(scheduleValue, new Date());
          return check.kind === "ok" ? ` vào ${formatVietnamTime(check.publishAt)}` : "";
        })()
      : "";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl">Kết quả vòng thi</h1>
        {status !== "UNKNOWN" && (
          <StatusBadge
            status={status === "NONE" ? "DRAFT" : status}
            label={
              status === "NONE"
                ? "Chưa lưu Dự thảo"
                : status === "STAGED"
                  ? "Dự thảo, chưa công bố"
                  : status === "SCHEDULED"
                    ? "Đã hẹn giờ"
                    : "Đã công bố"
            }
          />
        )}
      </div>
      {council && status !== "PUBLISHED" && (
        <CouncilPanel
          roundId={roundId}
          version={council.version}
          dirty={hasUnsavedEdits}
          locked={isLocked || isSaving || isPublishing}
        />
      )}
      {status === "SCHEDULED" && publishAt && (
        <div className="mt-2">
          <p role="status">
            Sẽ công bố lúc {formatVietnamTime(publishAt)}. Kết quả vẫn ở Dự thảo cho tới lúc đó.
          </p>
          {canPublish && (
            <Button
              type="button"
              variant="secondary"
              aria-disabled={!csrfToken || isPublishing}
              onClick={() => setIsCancelOpen(true)}
            >
              Hủy lịch công bố
            </Button>
          )}
        </div>
      )}
      {status === "PUBLISHED" && (
        <p className="mt-2" role="status">
          Đã công bố{publishedAt ? ` lúc ${formatVietnamTime(publishedAt)}` : ""}. Không thể hoàn
          tác hoặc chỉnh sửa.
        </p>
      )}
      {notice && (
        <p className="mt-2 font-medium text-success" role="status">
          {notice}
        </p>
      )}
      {isStale && !isLocked && (
        <p className="mt-2 font-medium text-warning-strong" role="status">
          Có bảng điểm vừa mở khóa hoặc vừa sửa. Hãy khóa lại, kiểm tra thứ hạng, rồi lưu lại Dự
          thảo.
        </p>
      )}

      {status === "PUBLISHED" && (
        <>
          <AwardPhotos roundId={roundId} />
          <ExtraAwards roundId={roundId} canGrant={canPublish} />
        </>
      )}

      <section aria-labelledby="ranking-heading" className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="ranking-heading" className="text-xl">
            Bảng xếp hạng
          </h2>
          <a
            href={`/api/v1/organizer/competitions/${encodeURIComponent(competitionId)}/exports/report.xlsx?roundId=${roundId}`}
            download
            className={actionStyles("secondary", "sm")}
          >
            Xuất Excel
          </a>
        </div>
        <p className="mt-1 text-muted">
          Hệ thống tính điểm trung bình các bảng điểm đã khóa. Khi bằng điểm, tiêu chí ưu tiên hơn
          được so trước.
        </p>
        <div className="mt-3">
          {council && !isLocked && !frozen && (
            <div className="my-4 flex flex-wrap items-end gap-3">
              <label>
                Số đội {council.final ? "đạt giải" : "đi tiếp"}
                <input
                  className="block rounded border p-2"
                  type="number"
                  min={1}
                  max={order.length}
                  value={count}
                  onChange={(e) => setCount(e.target.value)}
                />
              </label>
              <Button
                variant="secondary"
                disabledReason={
                  !Number.isInteger(+count) || +count < 1 || +count > order.length
                    ? "Nhập số đội hợp lệ."
                    : undefined
                }
                onClick={() =>
                  setRows(
                    Object.fromEntries(
                      order.map((r, i) => [
                        r.teamId,
                        {
                          ...rows[r.teamId]!,
                          outcome:
                            i < +count ? (council.final ? "AWARDED" : "ADVANCED") : "ELIMINATED",
                        },
                      ]),
                    ),
                  )
                }
              >
                Chọn theo thứ hạng
              </Button>
            </div>
          )}
          <RankingTable
            final={council?.final}
            items={data.rankings}
            rows={rows}
            errors={showErrors ? errors : {}}
            isLocked={isLocked || frozen}
            onChange={changeRow}
          />
        </div>
      </section>

      <TieSection
        ties={ties}
        names={names}
        isRequired={data.tieNeedsDecision}
        errors={showErrors ? errors : {}}
        isLocked={isLocked || frozen}
        onChange={changeTie}
      />

      {council && (exception || reason) && (
        <label className="block my-4 font-medium">
          Giải trình nội bộ khi chọn khác thứ hạng
          {exception && (
            <span className="block text-danger">
              Các đội liên quan:{" "}
              {order
                .filter((x) => exceptionIds.includes(x.teamId))
                .map((x) => x.teamName)
                .join(", ")}
            </span>
          )}
          <textarea
            className="block w-full rounded border p-3"
            required={exception}
            maxLength={2000}
            disabled={isLocked || frozen}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      )}
      {showErrors && hasErrors && (
        <p className="mt-4 text-danger" role="alert">
          Còn {Object.keys(errors).length} mục chưa hợp lệ. Sửa các ô được đánh dấu rồi lưu lại.
        </p>
      )}
      <ActionError error={saveProblem} title="Chưa lưu được Dự thảo" className="mt-4" />

      {!isLocked && !frozen && (
        <div className="mt-4 flex flex-wrap gap-3">
          <Button
            type="button"
            variant="secondary"
            loading={isSaving}
            onClick={() => void saveDraft()}
          >
            Lưu Dự thảo
          </Button>
        </div>
      )}

      <section aria-labelledby="preview-heading" className="mt-8">
        <h2 id="preview-heading" className="text-xl">
          Xem trước kết quả
        </h2>
        <p className="mt-1 text-muted">
          Xem trước phản ánh Dự thảo đã lưu gần nhất, không phải các thay đổi chưa lưu.
        </p>
        <div className="mt-3">
          <Button
            type="button"
            variant="secondary"
            loading={preview.kind === "loading"}
            disabledReason={savedBody === null ? "Lưu Dự thảo để xem trước." : undefined}
            onClick={() => void loadPreview()}
          >
            Xem trước bảng công khai và thông báo
          </Button>
        </div>
        {preview.kind === "ready" && <PreviewPanels preview={preview.data} />}
        {preview.kind === "error" && (
          <div className="mt-3">
            <ErrorAlert
              title="Chưa tải được bản xem trước"
              message={preview.problem.message}
              hint={preview.problem.hint}
              correlationId={preview.problem.correlationId}
              onRetry={() => void loadPreview()}
            />
          </div>
        )}
      </section>

      {!isLocked && !canPublish && (
        <p className="mt-8 text-muted">
          Bạn là Cộng tác viên. Chỉ Chủ trì cuộc thi hoặc Chủ trì đơn vị được công bố hoặc hẹn giờ
          công bố kết quả.
        </p>
      )}

      {!isLocked && canPublish && (
        <section aria-labelledby="publish-heading" className="mt-8">
          <h2 id="publish-heading" className="text-xl">
            Phát hành
          </h2>
          <fieldset className="mt-2 flex flex-col gap-2" disabled={isPublishing}>
            <legend className="font-medium">Thời điểm công bố</legend>
            <label className="flex min-h-touch items-center gap-2">
              <input
                type="radio"
                name="publish-mode"
                className="size-5"
                checked={mode === "now"}
                onChange={() => setMode("now")}
              />
              Công bố ngay
            </label>
            <label className="flex min-h-touch items-center gap-2">
              <input
                type="radio"
                name="publish-mode"
                className="size-5"
                checked={mode === "schedule"}
                onChange={() => setMode("schedule")}
              />
              Hẹn giờ
            </label>
            {mode === "schedule" && (
              <div>
                <label className="block text-sm font-medium" htmlFor="schedule-at">
                  Giờ công bố (giờ Việt Nam, GMT+7)
                </label>
                <input
                  id="schedule-at"
                  type="datetime-local"
                  className="min-h-touch rounded-md border border-border-control bg-surface px-3 py-2 text-base"
                  value={scheduleValue}
                  min={toVietnamInput(new Date())}
                  aria-invalid={scheduleError !== null}
                  aria-describedby={scheduleError ? "schedule-at-error" : undefined}
                  onChange={(event) => {
                    setScheduleValue(event.target.value);
                    setScheduleError(null);
                  }}
                />
                {scheduleError && (
                  <p id="schedule-at-error" className="mt-1 text-sm text-danger">
                    {scheduleError}
                  </p>
                )}
              </div>
            )}
          </fieldset>
          {publishBlockedReason && <p className="mt-2 text-muted">{publishBlockedReason}</p>}
          <div className="mt-3">
            <Button
              type="button"
              variant="cta"
              loading={isPublishing}
              disabledReason={undefined}
              aria-disabled={publishBlockedReason !== null || undefined}
              onClick={() => {
                if (publishBlockedReason === null) openConfirm();
              }}
            >
              {mode === "now" ? "Công bố ngay" : "Hẹn giờ công bố"}
            </Button>
          </div>
        </section>
      )}

      {publishProblem && (
        <div className="mt-4">
          <ErrorAlert
            title={
              status === "UNKNOWN"
                ? "Chưa rõ kết quả công bố"
                : status === "PUBLISHED"
                  ? "Kết quả đã được công bố"
                  : publishProblem.errorCode === SCORES_NOT_FINALIZED
                    ? "Điểm chưa chốt. Kết quả vẫn ở Dự thảo"
                    : "Công bố chưa thành công. Kết quả vẫn ở Dự thảo"
            }
            message={publishProblem.message}
            hint={
              status === "UNKNOWN"
                ? "Tải lại trang để kiểm tra trạng thái trước khi thao tác tiếp."
                : publishProblem.hint
            }
            correlationId={publishProblem.correlationId}
            onRetry={
              status === "UNKNOWN"
                ? () => window.location.reload()
                : isLocked || isDirty || isStale
                  ? undefined
                  : openConfirm
            }
          />
        </div>
      )}

      <ConfirmDialog
        open={isDialogOpen}
        onClose={() => setIsDialogOpen(false)}
        onConfirm={() => void publish()}
        title="Công bố kết quả?"
        description={`Bảng công khai, thông báo riêng cho ${teamCount} đội và huy hiệu hồ sơ được công bố cùng lúc${confirmWhen}. Thao tác này không thể hoàn tác.`}
        confirmLabel={
          mode === "now" ? `Công bố cho ${teamCount} đội` : `Hẹn giờ công bố cho ${teamCount} đội`
        }
        irreversible
        loading={isPublishing}
      />
      <ConfirmDialog
        open={isCancelOpen}
        onClose={() => setIsCancelOpen(false)}
        onConfirm={() => void cancelSchedule()}
        title="Hủy lịch công bố?"
        description="Kết quả trở lại Dự thảo và không tự công bố theo giờ đã hẹn. Muốn công bố, bạn phải hẹn giờ lại."
        cancelLabel="Giữ lịch"
        confirmLabel="Hủy lịch công bố"
        icon="alert"
      />
      <UnsavedChangesGuard when={hasUnsavedEdits && !isLocked && !isReloading} />
    </div>
  );
}
