"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useState } from "react";

import { actionStyles } from "@/components/ui/action-styles";
import {
  Button,
  ConfirmDialog,
  ActionError,
  ErrorAlert,
  LoadingSkeleton,
  NotFoundState,
  UnsavedChangesGuard,
} from "@/components/ui";
import { SubmissionFileList } from "@/components/submissions/submission-file-list";
import { submissionFieldEntries, submissionFieldLabel } from "@/lib/submissions/workspace-model";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  fetchJudgeAssignment,
  JudgeScoreApiError,
  lockJudgeScore,
  saveJudgeScoreDraft,
  type JudgeAssignmentDetail,
} from "@/lib/judging/score-workspace-api";
import {
  averageSelectedScores,
  canEmbedLink,
  initialScoreComments,
  hasUnsavedScore,
  initialScoreDraft,
  isScoreComplete,
  linkStatusLabel,
  parseCriterionScore,
  serializeScoreDraft,
  type ScoreComments,
  type ScoreDraft,
} from "@/lib/judging/score-workspace-model";

type LoadState = "loading" | "ready" | "not-found" | "error";

export function JudgeScoreWorkspace({ assignmentId }: { readonly assignmentId: string }) {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [assignment, setAssignment] = useState<JudgeAssignmentDetail | null>(null);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<ScoreDraft>({});
  const [comments, setComments] = useState<ScoreComments>({});
  const [overallComment, setOverallComment] = useState("");
  const [loadingError, setLoadingError] = useState<JudgeScoreApiError | null>(null);
  const [actionError, setActionError] = useState<JudgeScoreApiError | null>(null);
  const [saving, setSaving] = useState(false);
  const [locking, setLocking] = useState(false);
  const [confirmLock, setConfirmLock] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const commentId = useId();

  const load = useCallback(async () => {
    try {
      const next = await fetchJudgeAssignment(assignmentId);
      setAssignment(next);
      setInputs({});
      setDraft(initialScoreDraft(next));
      setComments(initialScoreComments(next));
      setOverallComment(next.score?.overallComment ?? "");
      setLoadingError(null);
      setLoadState("ready");
    } catch (error) {
      if (error instanceof JudgeScoreApiError && error.body.statusCode === 404) {
        setLoadState("not-found");
      } else {
        setLoadingError(
          error instanceof JudgeScoreApiError
            ? error
            : new JudgeScoreApiError({
                statusCode: 0,
                errorCode: "NETWORK_ERROR",
                message: "Không tải được bài dự thi.",
                hint: "Kiểm tra kết nối mạng rồi thử tải lại.",
              }),
        );
        setLoadState("error");
      }
    }
  }, [assignmentId]);

  useEffect(() => {
    let active = true;
    void fetchJudgeAssignment(assignmentId)
      .then((next) => {
        if (!active) return;
        setAssignment(next);
        setInputs({});
        setDraft(initialScoreDraft(next));
        setComments(initialScoreComments(next));
        setOverallComment(next.score?.overallComment ?? "");
        setLoadState("ready");
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof JudgeScoreApiError && error.body.statusCode === 404) {
          setLoadState("not-found");
          return;
        }
        setLoadingError(
          error instanceof JudgeScoreApiError
            ? error
            : new JudgeScoreApiError({
                statusCode: 0,
                errorCode: "NETWORK_ERROR",
                message: "Không tải được bài dự thi.",
                hint: "Kiểm tra kết nối mạng rồi thử tải lại.",
              }),
        );
        setLoadState("error");
      });
    return () => {
      active = false;
    };
  }, [assignmentId]);

  const locked =
    assignment?.score?.status === "LOCKED" || assignment?.assignmentStatus === "LOCKED";
  const writable = assignment?.round.status === "JUDGING" && !locked && !saving && !locking;
  const complete = assignment !== null && isScoreComplete(assignment, draft);
  const invalid = Object.values(draft).some(Number.isNaN);
  const previewAverage = averageSelectedScores(draft);

  async function saveDraft() {
    if (!assignment || !writable || invalid) return;
    setSaving(true);
    setActionError(null);
    setSavedNotice(null);
    try {
      await saveJudgeScoreDraft(assignment.assignmentId, {
        items: serializeScoreDraft(assignment, draft, comments),
        overallComment: overallComment.trim() || null,
      });
      await load();
      setSavedNotice("Bản nháp điểm đã được lưu.");
    } catch (error) {
      if (error instanceof JudgeScoreApiError) {
        setActionError(error);
        if (error.body.errorCode === "SCORE_LOCKED") await load();
      } else {
        setActionError(
          new JudgeScoreApiError({
            statusCode: 0,
            errorCode: "NETWORK_ERROR",
            message: "Không lưu được bản nháp điểm.",
            hint: "Kiểm tra kết nối mạng rồi thử lại.",
          }),
        );
      }
    } finally {
      setSaving(false);
    }
  }

  async function confirmAndLock() {
    if (!assignment || !writable || !complete) return;
    setLocking(true);
    setActionError(null);
    setSavedNotice(null);
    try {
      const saved = await saveJudgeScoreDraft(assignment.assignmentId, {
        items: serializeScoreDraft(assignment, draft, comments),
        overallComment: overallComment.trim() || null,
      });
      await lockJudgeScore(assignment.assignmentId, saved.revision);
      setConfirmLock(false);
      await load();
      setSavedNotice("Bảng điểm đã được khóa.");
    } catch (error) {
      setConfirmLock(false);
      if (error instanceof JudgeScoreApiError) {
        setActionError(error);
        if (error.body.errorCode === "SCORE_LOCKED") await load();
      } else {
        setActionError(
          new JudgeScoreApiError({
            statusCode: 0,
            errorCode: "NETWORK_ERROR",
            message: "Không khóa được bảng điểm.",
            hint: "Kiểm tra kết nối mạng rồi thử lại.",
          }),
        );
      }
    } finally {
      setLocking(false);
    }
  }

  if (loadState === "loading") {
    return <LoadingSkeleton variant="lines" count={8} label="Đang tải bài chấm" />;
  }
  if (loadState === "not-found") return <NotFoundState />;
  if (loadState === "error" || assignment === null) {
    return (
      <JudgeScoreLoadError
        error={loadingError}
        onRetry={() => {
          setLoadState("loading");
          void load();
        }}
      />
    );
  }

  const scoreState = assignment.score?.status === "LOCKED" || locked ? "LOCKED" : "IN_PROGRESS";
  const deadline = assignment.round.judgingDeadlineAt
    ? new Intl.DateTimeFormat("vi-VN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Ho_Chi_Minh",
      }).format(new Date(assignment.round.judgingDeadlineAt))
    : null;

  return (
    <div className="mx-auto w-full max-w-[1600px] px-4 py-5 md:px-6">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted">Chấm bài · {assignment.round.name}</p>
          <h1 className="mt-1 text-2xl font-semibold">Bài dự thi</h1>
          <p className="mt-1 text-sm text-muted">
            Phiên bản {assignment.submission.submittedVersionNo}
            {deadline ? ` · Hạn chấm ${deadline} (GMT+7)` : ""}
          </p>
        </div>
        <StatusBadge
          status={scoreState}
          label={
            locked ? "Đã khóa" : assignment.round.status === "DONE" ? "Đã kết thúc" : "Đang chấm"
          }
        />
      </header>

      <div className="grid min-w-0 grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(390px,2fr)]">
        {/* Từ xl: bài dự thi đứng yên cạnh phiếu chấm, bài dài thì cuộn riêng. Cần tabIndex để cuộn được
            bằng bàn phím khi bài chỉ có chữ. */}
        <section
          aria-labelledby="submission-heading"
          tabIndex={0}
          className="min-w-0 space-y-4 xl:pinned-pane"
        >
          <h2 id="submission-heading" className="text-xl font-semibold">
            Bài dự thi
          </h2>
          {submissionFieldEntries(assignment.submission.fields).map(([key, value]) => (
            <article key={key} className="min-w-0 rounded-lg border border-border bg-surface p-4">
              <h3 className="font-medium">{submissionFieldLabel(key)}</h3>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">
                {value}
              </p>
            </article>
          ))}
          {assignment.submission.links.map((link) => {
            const embedded = canEmbedLink(link);
            const blocked = link.checkStatus === "BLOCKED_DOMAIN";
            return (
              <article
                key={link.linkId}
                className="min-w-0 overflow-hidden rounded-lg border border-border bg-surface"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <h3 className="font-medium">{submissionFieldLabel(link.fieldKey)}</h3>
                    <p className="mt-1 break-all text-sm text-muted">{link.url}</p>
                    <p className="mt-1 text-sm text-muted">{linkStatusLabel(link.checkStatus)}</p>
                    {link.failureReason && (
                      <p className="mt-1 text-sm text-warning-strong">{link.failureReason}</p>
                    )}
                  </div>
                  {!blocked && (
                    <a
                      className={actionStyles("secondary", "sm")}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Mở trong cửa sổ mới <span aria-hidden="true">↗</span>
                    </a>
                  )}
                </div>
                {embedded ? (
                  <iframe
                    className="h-[min(70vh,720px)] w-full border-t border-border bg-surface-sunken"
                    src={link.url}
                    title={`Tài liệu PDF: ${submissionFieldLabel(link.fieldKey)}`}
                    sandbox="allow-scripts allow-same-origin"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <p className="border-t border-border bg-surface-sunken px-4 py-3 text-sm text-muted">
                    Đường dẫn này không thể nhúng trong trang. Dùng nút mở cửa sổ mới để xem.
                  </p>
                )}
              </article>
            );
          })}
          {assignment.submission.files.length > 0 && (
            <section
              aria-labelledby="files-heading"
              className="rounded-lg border border-border bg-surface p-4"
            >
              <h3 id="files-heading" className="font-medium">
                Tệp đính kèm
              </h3>
              <SubmissionFileList
                submissionId={assignment.submission.submissionId}
                files={assignment.submission.files}
              />
            </section>
          )}
          {assignment.submission.links.length === 0 && assignment.submission.files.length === 0 && (
            <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">
              Bài nộp không có đường dẫn hoặc tệp đính kèm.
            </p>
          )}
        </section>

        <section
          aria-labelledby="score-heading"
          className="min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm md:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="score-heading" className="text-xl font-semibold">
              Phiếu chấm điểm
            </h2>
            {locked && (
              <span className="text-sm font-medium text-muted">
                Chỉ đọc · Ban tổ chức có thể mở khóa
              </span>
            )}
          </div>

          {actionError && (
            <ActionError
              className="mt-4"
              title={
                actionError.body.errorCode === "SCORE_LOCKED"
                  ? "Bảng điểm đã được khóa"
                  : "Không hoàn tất được thao tác"
              }
              error={
                actionError.body.errorCode === "SCORE_LOCKED"
                  ? {
                      ...actionError.body,
                      hint: "Điểm đã khóa và không thể sửa. Liên hệ Ban tổ chức nếu cần mở khóa; thay đổi được ghi nhật ký.",
                    }
                  : actionError.body
              }
              onRetry={
                actionError.body.errorCode === "SCORE_LOCKED" ? undefined : () => void load()
              }
              retryLabel="Tải lại trạng thái"
            />
          )}

          {assignment.rubric.length < 3 || assignment.rubric.length > 5 ? (
            <p
              role="alert"
              className="mt-4 rounded-md border border-danger bg-danger-subtle p-3 text-sm text-danger"
            >
              Cuộc thi chưa có đủ 3 đến 5 tiêu chí hợp lệ nên chưa khóa điểm được. Hãy báo Ban tổ
              chức.
            </p>
          ) : null}

          <div className="mt-4 space-y-5">
            {assignment.rubric.map((criterion, index) => (
              <fieldset
                key={criterion.criterionId}
                className="min-w-0 border-b border-border pb-5 last:border-b-0"
              >
                <legend className="font-medium">
                  {index + 1}. {criterion.name} <span className="text-sm text-muted">(1–10)</span>
                </legend>
                {criterion.description && (
                  <p className="mt-1 text-sm text-muted">{criterion.description}</p>
                )}
                <div
                  role="group"
                  aria-label={`Điểm cho ${criterion.name}`}
                  className="mt-3 grid grid-cols-5 gap-2"
                >
                  {Array.from({ length: 10 }, (_, offset) => offset + 1).map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={actionStyles(
                        draft[criterion.criterionId] === value ? "primary" : "secondary",
                        "sm",
                      )}
                      aria-pressed={draft[criterion.criterionId] === value}
                      aria-label={`Điểm ${value}`}
                      disabled={!writable}
                      onClick={() => {
                        setInputs((current) => ({
                          ...current,
                          [criterion.criterionId]: String(value),
                        }));
                        setDraft((current) => ({ ...current, [criterion.criterionId]: value }));
                        setSavedNotice(null);
                      }}
                    >
                      {value}
                    </button>
                  ))}
                </div>
                <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  Điểm từ 1 đến 10 (bước 0,1)
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label={`Điểm từ 1 đến 10 (bước 0,1) cho ${criterion.name}`}
                    aria-invalid={Number.isNaN(draft[criterion.criterionId])}
                    aria-describedby={
                      Number.isNaN(draft[criterion.criterionId])
                        ? `${commentId}-${criterion.criterionId}-score-error`
                        : undefined
                    }
                    className="min-h-11 w-24 rounded-md border border-border-control bg-surface px-3 text-base focus:outline-2 focus:outline-primary"
                    placeholder="8,5"
                    disabled={!writable}
                    value={
                      inputs[criterion.criterionId] ??
                      String(draft[criterion.criterionId] ?? "").replace(".", ",")
                    }
                    onChange={(event) => {
                      const text = event.target.value;
                      setInputs((current) => ({ ...current, [criterion.criterionId]: text }));
                      setDraft((current) => ({
                        ...current,
                        [criterion.criterionId]: parseCriterionScore(text),
                      }));
                      setSavedNotice(null);
                    }}
                  />
                </label>
                {Number.isNaN(draft[criterion.criterionId]) && (
                  <p
                    id={`${commentId}-${criterion.criterionId}-score-error`}
                    role="alert"
                    className="mt-1 text-sm"
                  >
                    Nhập điểm từ 1 đến 10 với tối đa một chữ số thập phân, ví dụ 8,5.
                  </p>
                )}
                <label
                  htmlFor={`${commentId}-${criterion.criterionId}`}
                  className="mt-3 block text-sm font-medium"
                >
                  Nhận xét tiêu chí
                </label>
                <textarea
                  id={`${commentId}-${criterion.criterionId}`}
                  className="mt-1 min-h-20 w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base focus:border-primary focus:outline-2 focus:outline-offset-2 focus:outline-primary disabled:bg-surface-sunken"
                  value={comments[criterion.criterionId] ?? ""}
                  onChange={(event) => {
                    setComments((current) => ({
                      ...current,
                      [criterion.criterionId]: event.target.value,
                    }));
                    setSavedNotice(null);
                  }}
                  disabled={!writable || draft[criterion.criterionId] === undefined}
                />
                {draft[criterion.criterionId] === undefined && writable && (
                  <p className="mt-1 text-sm text-muted">
                    Chọn điểm cho tiêu chí để ghi nhận xét kèm theo.
                  </p>
                )}
              </fieldset>
            ))}
          </div>

          <div className="mt-2">
            <label htmlFor={`${commentId}-overall`} className="block font-medium">
              Nhận xét chung
            </label>
            <textarea
              id={`${commentId}-overall`}
              className="mt-1 min-h-24 w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base focus:border-primary focus:outline-2 focus:outline-offset-2 focus:outline-primary disabled:bg-surface-sunken"
              value={overallComment}
              onChange={(event) => {
                setOverallComment(event.target.value);
                setSavedNotice(null);
              }}
              disabled={!writable}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md bg-surface-sunken p-3">
            <p className="font-medium">
              Tạm tính:{" "}
              {previewAverage === null
                ? "Chưa có điểm"
                : previewAverage.toLocaleString("vi-VN", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
            </p>
            <p className="text-sm text-muted">
              Đã chọn {Object.values(draft).filter((value) => Number.isFinite(value)).length}/
              {assignment.rubric.length} tiêu chí
            </p>
          </div>

          {savedNotice && (
            <p role="status" aria-live="polite" className="mt-3 text-sm text-success">
              {savedNotice}
            </p>
          )}

          <div className="mt-4 flex flex-wrap justify-end gap-3">
            <Button
              variant="secondary"
              loading={saving}
              disabledReason={
                !writable
                  ? "Bảng điểm chỉ đọc."
                  : invalid
                    ? "Kiểm tra lại điểm đã nhập."
                    : undefined
              }
              onClick={() => void saveDraft()}
            >
              Lưu điểm nháp
            </Button>
            {!locked && (
              <Button
                variant="cta"
                disabledReason={
                  !writable
                    ? "Bảng điểm chỉ đọc."
                    : !complete
                      ? "Chọn điểm cho tất cả tiêu chí trước khi khóa."
                      : undefined
                }
                onClick={() => setConfirmLock(true)}
              >
                Nộp và khóa điểm
              </Button>
            )}
          </div>
        </section>
      </div>

      <UnsavedChangesGuard
        when={
          assignment.round.status === "JUDGING" &&
          !locked &&
          hasUnsavedScore(assignment, draft, comments, overallComment)
        }
      />
      <ConfirmDialog
        open={confirmLock}
        onClose={() => setConfirmLock(false)}
        onConfirm={() => void confirmAndLock()}
        title="Khóa bảng điểm?"
        description="Sau khi khóa, bạn không thể tự sửa điểm. Ban tổ chức có thể mở khóa và thao tác đó được ghi nhật ký."
        confirmLabel="Khóa bảng điểm"
        irreversible
        loading={locking}
      />
    </div>
  );
}

const FIRST_SERVER_ERROR = 500;
const TOO_MANY_REQUESTS = 429;

/** Tải lại chỉ có ích khi lỗi do mạng hoặc máy chủ; trạng thái nghiệp vụ thì thử lại vẫn vậy. */
function isRetryable(error: JudgeScoreApiError | null): boolean {
  if (error === null) return true;
  const { statusCode } = error.body;
  return statusCode === 0 || statusCode === TOO_MANY_REQUESTS || statusCode >= FIRST_SERVER_ERROR;
}

/** Lỗi CONFLICT không kèm lý do chỉ báo "trạng thái không cho phép", nên màn hình nói rõ hơn. */
function describeLoadError(error: JudgeScoreApiError | null): {
  readonly message: string;
  readonly hint: string;
} {
  if (error?.body.errorCode === "CONFLICT" && error.body.details?.reason === undefined) {
    return {
      message: "Bài này hiện chưa mở để chấm.",
      hint: "Vòng thi có thể chưa tới giai đoạn chấm, đã kết thúc, hoặc bài nộp chưa sẵn sàng. Liên hệ Ban tổ chức nếu bạn cần chấm ngay.",
    };
  }
  return {
    message: error?.body.message ?? "Không tải được bài dự thi.",
    hint: error?.body.hint ?? "Tải lại trang để thử lại.",
  };
}

export function JudgeScoreLoadError({
  error,
  onRetry,
}: {
  readonly error: JudgeScoreApiError | null;
  readonly onRetry: () => void;
}) {
  const undeclared =
    error?.body.errorCode === "CONFLICT" && error.body.details?.reason === "COI_UNDECLARED";
  const related =
    error?.body.errorCode === "COI_CONFLICT" ||
    error?.body.details?.reason === "FACULTY_REVIEW_PENDING";
  const { message, hint } = describeLoadError(error);
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <ErrorAlert
        title="Không mở được bài chấm"
        message={message}
        hint={hint}
        correlationId={error?.body.correlationId}
        onRetry={isRetryable(error) ? onRetry : undefined}
      />
      <div className="flex flex-wrap gap-3">
        {undeclared && (
          <Link href="/judge/conflicts" className={actionStyles("cta")}>
            Đi tới khai báo xung đột lợi ích
          </Link>
        )}
        <Link
          href="/judge/assignments"
          className={actionStyles(undeclared ? "secondary" : "primary")}
        >
          Về bài được phân công
        </Link>
        {related && (
          <Link href="/judge/conflicts" className={actionStyles("secondary")}>
            Xem khai báo xung đột lợi ích
          </Link>
        )}
      </div>
    </div>
  );
}
