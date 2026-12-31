"use client";
// Ma trận bài dự thi × Giám khảo (API-165, API-98): chọn từ danh sách, không kéo thả,
// không bỏ chọn để xóa, chỉ cảnh báo < 2 giám khảo khi dữ liệu cả vòng đầy đủ.
import { useId, useMemo, useRef, useState } from "react";

import {
  ActionError,
  Button,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  StatusBadge,
} from "@/components/ui";
import {
  createJudgeAssignments,
  type MatrixTeam,
  isClientApiError,
  type CompetitionJudgeItem,
  type JudgeAssignmentStatus,
  type OrganizerCompetitionRound,
  type PaginationMeta,
  type RoundJudgeAssignmentRow,
} from "@/lib/judging/api-client";
import {
  MAX_MANUAL_JUDGES_PER_BATCH,
  MIN_JUDGES_PER_SUBMISSION,
  canReplaceAssignment,
  canUnlockScore,
  countAvailableJudges,
  describeAssignmentStatus,
  describeJudgingMutationError,
  describeScoreStatus,
  formatJudgingDateTime,
  getRoundNotAssignableReason,
  getShortId,
  groupAssignmentsBySubmission,
  isAssignmentOverdue,
  isRoundAssignable,
  isRoundCoverageComplete,
  isRoundReplaceable,
  isSubmissionUnderAssigned,
} from "@/lib/judging/view-models";

import { FacultyDecision } from "./faculty-decision";

export interface AssignmentMatrixProps {
  competitionId?: string;
  teams?: readonly MatrixTeam[];
  readonly round: OrganizerCompetitionRound | null;
  readonly judges: readonly CompetitionJudgeItem[];
  readonly assignments: readonly RoundJudgeAssignmentRow[];
  readonly meta: PaginationMeta;
  readonly statusFilter: JudgeAssignmentStatus | "";
  readonly pageSize: number;
  readonly loading: boolean;
  readonly error: {
    readonly message: string;
    readonly hint: string;
    readonly correlationId: string | null;
  } | null;
  readonly serverNowMs: number;
  readonly onChangeStatusFilter: (status: JudgeAssignmentStatus | "") => void;
  readonly onChangePage: (page: number) => void;
  readonly onChangePageSize: (size: number) => void;
  readonly onRetry: () => void;
  readonly onMutationSuccess: (message: string) => void;
  readonly onRequestReplace: (
    assignment: RoundJudgeAssignmentRow,
    activeJudgeIds: ReadonlySet<string>,
  ) => void;
  readonly onRequestUnlock: (assignment: RoundJudgeAssignmentRow) => void;
}

const STATUS_FILTER_OPTIONS: ReadonlyArray<{
  readonly value: JudgeAssignmentStatus | "";
  readonly label: string;
}> = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "ASSIGNED", label: "Đã phân công" },
  { value: "IN_PROGRESS", label: "Đang chấm" },
  { value: "LOCKED", label: "Đã khóa điểm" },
  { value: "REPLACED", label: "Đã thay thế" },
];

export function AssignmentMatrix({
  round,
  judges,
  competitionId,
  teams,
  assignments,
  meta,
  statusFilter,
  pageSize,
  loading,
  error,
  serverNowMs,
  onChangeStatusFilter,
  onChangePage,
  onChangePageSize,
  onRetry,
  onMutationSuccess,
  onRequestReplace,
  onRequestUnlock,
}: AssignmentMatrixProps) {
  const statusSelectId = useId();
  const sizeSelectId = useId();
  const [selectedBySubmission, setSelectedBySubmission] = useState<
    Readonly<Record<string, readonly string[]>>
  >({});
  const [mutatingKey, setMutatingKey] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<{
    readonly title: string;
    readonly message: string;
    readonly hint: string;
    readonly correlationId: string | null;
    readonly errorCode?: string;
  } | null>(null);
  const inFlightRef = useRef(false);

  const groups = useMemo(
    () => groupAssignmentsBySubmission(assignments, teams),
    [assignments, teams],
  );
  const coverageComplete = teams !== undefined || isRoundCoverageComplete(meta, statusFilter);
  const roundAssignable = isRoundAssignable(round, serverNowMs);
  const roundReplaceable = isRoundReplaceable(round);
  const roundDisabledReason = getRoundNotAssignableReason(round, serverNowMs);

  // Chỉ đưa giám khảo ACCEPTED hoặc đã có mặt trong assignment của trang hiện tại vào cột ma trận.
  const matrixJudges = useMemo(() => {
    const columns: Array<{
      readonly judgeId: string;
      readonly displayName: string;
      readonly accepted: boolean;
      readonly coiDeclared: boolean;
      readonly hasFacultyNotes: boolean;
      readonly hasDirectConflictNotes: boolean;
    }> = [];
    const seen = new Set<string>();

    for (const judge of judges) {
      if (judge.judgeId === null) continue;
      seen.add(judge.judgeId);
      columns.push({
        judgeId: judge.judgeId,
        displayName: judge.name ?? `Lời mời #${getShortId(judge.invitationId)}`,
        accepted: judge.invitationStatus === "ACCEPTED",
        coiDeclared: judge.coiDeclared,
        hasFacultyNotes: judge.conflictFaculties.length > 0,
        hasDirectConflictNotes: judge.conflictTeamIds.length > 0,
      });
    }

    for (const row of assignments) {
      if (seen.has(row.judgeId)) continue;
      seen.add(row.judgeId);
      columns.push({
        judgeId: row.judgeId,
        displayName: row.judgeName,
        accepted: false,
        coiDeclared: false,
        hasFacultyNotes: false,
        hasDirectConflictNotes: false,
      });
    }

    return columns;
  }, [judges, assignments]);

  const currentJudgeCount = matrixJudges.filter(({ accepted }) => accepted).length;
  const formerJudgeCount = matrixJudges.length - currentJudgeCount;
  const readyJudgeCount = matrixJudges.filter(
    ({ accepted, coiDeclared }) => accepted && coiDeclared,
  ).length;

  function toggleJudgeSelection(submissionId: string, judgeId: string) {
    setMutationError(null);
    setSelectedBySubmission((prev) => {
      const current = prev[submissionId] ?? [];
      if (current.includes(judgeId)) {
        return { ...prev, [submissionId]: current.filter((id) => id !== judgeId) };
      }
      if (current.length >= MAX_MANUAL_JUDGES_PER_BATCH) return prev;
      return { ...prev, [submissionId]: [...current, judgeId] };
    });
  }

  async function handleAssignManual(submissionId: string, teamName: string) {
    if (!round || inFlightRef.current || mutatingKey !== null || !roundAssignable) return;
    const judgeIds = (selectedBySubmission[submissionId] ?? []).filter(
      (id) =>
        !teams ||
        teams.find((t) => t.submissionId === submissionId)?.judging.eligibility[id] === "ELIGIBLE",
    );
    if (judgeIds.length === 0) return;

    inFlightRef.current = true;
    setMutatingKey(`manual:${submissionId}`);
    setMutationError(null);
    try {
      await createJudgeAssignments(round.id, {
        mode: "MANUAL",
        assignments: [{ submissionId, judgeIds }],
      });
      setSelectedBySubmission((prev) => ({ ...prev, [submissionId]: [] }));
      onMutationSuccess(`Đã bổ sung ${judgeIds.length} giám khảo cho bài của đội ${teamName}.`);
    } catch (err: unknown) {
      if (isClientApiError(err)) {
        const mapped = describeJudgingMutationError(err, "assign");
        setMutationError({
          ...mapped,
          correlationId: err.correlationId,
          errorCode: err.errorCode,
        });
      } else {
        setMutationError({
          title: "Chưa lưu được phân công",
          message: "Không thể kết nối tới máy chủ.",
          hint: "Kiểm tra kết nối mạng rồi thử lại.",
          correlationId: null,
        });
      }
    } finally {
      inFlightRef.current = false;
      setMutatingKey(null);
    }
  }

  async function handleAssignAuto(submissionId: string, teamName: string) {
    if (!round || inFlightRef.current || mutatingKey !== null || !roundAssignable) return;
    inFlightRef.current = true;
    setMutatingKey(`auto:${submissionId}`);
    setMutationError(null);
    try {
      await createJudgeAssignments(round.id, {
        mode: "AUTO",
        assignments: [{ submissionId, judgeIds: [] }],
      });
      setSelectedBySubmission((prev) => ({ ...prev, [submissionId]: [] }));
      onMutationSuccess(
        `Đã phân công tự động đủ ${MIN_JUDGES_PER_SUBMISSION} giám khảo hợp lệ cho bài của đội ${teamName}.`,
      );
    } catch (err: unknown) {
      if (isClientApiError(err)) {
        const mapped = describeJudgingMutationError(err, "assign");
        setMutationError({
          ...mapped,
          correlationId: err.correlationId,
          errorCode: err.errorCode,
        });
      } else {
        setMutationError({
          title: "Chưa phân công tự động được",
          message: "Không thể kết nối tới máy chủ.",
          hint: "Kiểm tra kết nối mạng rồi thử lại.",
          correlationId: null,
        });
      }
    } finally {
      inFlightRef.current = false;
      setMutatingKey(null);
    }
  }

  const fromRow = meta.total === 0 ? 0 : (meta.page - 1) * meta.size + 1;
  const toRow = Math.min(meta.page * meta.size, meta.total);

  return (
    <section aria-labelledby="ma-tran-phan-cong-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="ma-tran-phan-cong-heading" className="text-xl font-semibold text-text">
            Ma trận phân công chấm
          </h2>
          {roundAssignable && (
            <p className="text-sm text-muted">
              Chọn giám khảo trong ô để thêm phân công. Giám khảo báo bận hoặc quá hạn thì bấm Thay
              thế, khi bảng điểm chưa khóa.
            </p>
          )}
          {matrixJudges.length > 0 && (
            <p className="text-sm text-muted">
              {currentJudgeCount} giám khảo hiện tại
              {formerJudgeCount > 0 &&
                `, ${formerJudgeCount} người từng tham gia và không nhận bài mới`}
              .
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={statusSelectId} className="text-sm font-medium text-text">
              Lọc trạng thái
            </label>
            <select
              id={statusSelectId}
              value={statusFilter}
              disabled={loading || round === null}
              onChange={(event) =>
                onChangeStatusFilter(event.target.value as JudgeAssignmentStatus | "")
              }
              className="min-h-touch rounded-md border border-border-control bg-surface px-3 text-base text-text focus:border-primary disabled:cursor-not-allowed disabled:bg-surface-sunken"
            >
              {STATUS_FILTER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={sizeSelectId} className="text-sm font-medium text-text">
              Số dòng/trang
            </label>
            <select
              id={sizeSelectId}
              value={String(pageSize)}
              disabled={loading || round === null}
              onChange={(event) => onChangePageSize(Number(event.target.value))}
              className="min-h-touch rounded-md border border-border-control bg-surface px-3 text-base text-text focus:border-primary disabled:cursor-not-allowed disabled:bg-surface-sunken"
            >
              {[20, 50, 100].map((size) => (
                <option key={size} value={String(size)}>
                  {size} dòng
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {roundAssignable && (
        <div
          role="note"
          className="flex flex-col gap-2 rounded-md border border-info bg-info-subtle p-4 text-sm text-text"
        >
          <p className="flex items-center gap-2 font-semibold text-info">
            <Icon name="info" />
            <span>Kiểm tra phân công</span>
          </p>
          <p>
            Mỗi bài cần ít nhất hai giám khảo hợp lệ. Chọn Tất cả trạng thái để thấy cả bài chưa có
            giám khảo.
          </p>
        </div>
      )}

      {roundAssignable && readyJudgeCount < MIN_JUDGES_PER_SUBMISSION && (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-md border border-warning-strong bg-warning-subtle p-3.5 text-sm text-warning"
        >
          <Icon name="alert" className="mt-0.5 shrink-0" />
          <p>
            Mới có {readyJudgeCount}/{MIN_JUDGES_PER_SUBMISSION} giám khảo đã nhận lời và khai báo
            xung đột. Mời thêm hoặc nhắc giám khảo khai báo ở tab Hội đồng chấm trước khi phân công.
          </p>
        </div>
      )}

      {!coverageComplete && assignments.length > 0 && (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-md border border-warning-strong bg-warning-subtle p-3.5 text-sm text-warning"
        >
          <Icon name="alert" className="mt-0.5 shrink-0" />
          <p>
            Đang hiển thị{" "}
            {statusFilter !== ""
              ? "dữ liệu đã lọc trạng thái"
              : `trang ${meta.page}/${meta.totalPages}`}{" "}
            nên số giám khảo mỗi bài có thể chưa đủ. Chọn Tất cả trạng thái và tăng số dòng mỗi
            trang để xem cả vòng.
          </p>
        </div>
      )}

      {roundDisabledReason !== null && round !== null && (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-md border border-border-control bg-surface-sunken p-3.5 text-sm text-text"
        >
          <Icon name="info" className="mt-0.5 shrink-0 text-muted" />
          <p>{roundDisabledReason}</p>
        </div>
      )}

      <ActionError error={mutationError} title={mutationError?.title} />

      {loading ? (
        <LoadingSkeleton variant="table" />
      ) : error !== null ? (
        <ErrorAlert
          title="Không tải được ma trận phân công"
          message={error.message}
          hint={error.hint}
          correlationId={error.correlationId}
          onRetry={onRetry}
        />
      ) : round === null ? (
        <div className="rounded-lg border border-border bg-surface p-6 text-center text-muted">
          Cuộc thi chưa có vòng thi nào để hiển thị phân công.
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface p-6 text-center text-muted">
          <p className="font-medium text-text">
            {statusFilter === ""
              ? "Chưa có bài dự thi trong vòng này."
              : "Không có phân công phù hợp với trạng thái đang lọc."}
          </p>
          <p className="mt-1 text-sm">
            {statusFilter === ""
              ? "Khi vòng thi có bài đã nộp, ma trận sẽ hiển thị tại đây."
              : "Hãy đổi bộ lọc sang Tất cả trạng thái để kiểm tra toàn bộ vòng."}
          </p>
        </div>
      ) : (
        <>
          <div
            role="region"
            aria-label="Bảng ma trận bài dự thi và giám khảo"
            tabIndex={0}
            className="overflow-x-auto rounded-lg border border-border bg-surface shadow-sm"
          >
            <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
              <caption className="sr-only">
                Ma trận phân công chấm vòng {round.name}. Các phân công đã thay thế không được tính
                vào tổng số giám khảo đang phụ trách.
              </caption>
              <thead className="bg-surface-sunken">
                <tr>
                  <th
                    scope="col"
                    className="min-w-44 border-r border-b border-border-control bg-surface-sunken px-3 py-3 font-semibold text-text md:sticky md:left-0 md:z-(--z-sticky)"
                  >
                    Bài dự thi / Đội thi
                  </th>
                  {matrixJudges.map((judge) => (
                    <th
                      key={judge.judgeId}
                      scope="col"
                      className="min-w-40 border-r border-b border-border-control px-3 py-3 align-top font-semibold text-text last:border-r-0"
                    >
                      <div className="flex flex-col gap-1">
                        <span>{judge.displayName}</span>
                        {!judge.accepted ? (
                          <span className="text-sm font-normal text-muted">
                            Không còn nhận phân công mới
                          </span>
                        ) : !judge.coiDeclared ? (
                          <span className="flex items-center gap-1 text-sm font-normal text-warning">
                            <Icon name="alert" className="size-3.5" />
                            <span>Chưa khai báo xung đột</span>
                          </span>
                        ) : judge.hasDirectConflictNotes || judge.hasFacultyNotes ? (
                          <span className="flex items-center gap-1 text-sm font-normal text-warning">
                            <Icon name="info" className="size-3.5" />
                            <span>Có lưu ý xung đột</span>
                          </span>
                        ) : (
                          <span className="text-sm font-normal text-success">
                            Đã khai báo, không xung đột
                          </span>
                        )}
                      </div>
                    </th>
                  ))}
                  {roundAssignable && (
                    <th
                      scope="col"
                      className="min-w-44 border-b border-border-control px-3 py-3 align-top font-semibold text-text"
                    >
                      Thao tác phân công
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => {
                  const team = teams?.find((t) => t.submissionId === group.submissionId);
                  const selectedIds = (selectedBySubmission[group.submissionId] ?? []).filter(
                    (id) => !teams || team?.judging.eligibility[id] === "ELIGIBLE",
                  );
                  const underAssigned = isSubmissionUnderAssigned(group, coverageComplete);
                  const activeJudgeIds = new Set(group.activeByJudgeId.keys());
                  const hasEnoughJudges =
                    team === undefined
                      ? readyJudgeCount >= MIN_JUDGES_PER_SUBMISSION
                      : countAvailableJudges(team.judging.eligibility, activeJudgeIds) >=
                        MIN_JUDGES_PER_SUBMISSION;
                  const manualBusy = mutatingKey === `manual:${group.submissionId}`;
                  const autoBusy = mutatingKey === `auto:${group.submissionId}`;
                  const anyBusy = mutatingKey !== null;

                  return (
                    <tr key={group.submissionId} className="border-b border-border last:border-b-0">
                      <th
                        scope="row"
                        className="border-r border-border bg-surface px-3 py-3 align-top font-normal md:sticky md:left-0 md:z-(--z-sticky)"
                      >
                        <div className="flex flex-col gap-1.5">
                          <span className="font-semibold text-text">{group.teamName}</span>
                          <span className="font-mono text-sm text-muted">
                            Bài #{getShortId(group.submissionId)}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge
                              status={
                                underAssigned ? "PENDING" : coverageComplete ? "ELIGIBLE" : "DRAFT"
                              }
                              label={
                                coverageComplete
                                  ? `${group.activeJudgeCount} giám khảo phụ trách`
                                  : `${group.activeJudgeCount} trên trang này`
                              }
                            />
                            {underAssigned && (
                              <span className="text-sm font-medium text-warning">
                                Cảnh báo: thiếu giám khảo (cần tối thiểu {MIN_JUDGES_PER_SUBMISSION}
                                )
                              </span>
                            )}
                          </div>
                          {group.replacedRows.length > 0 && (
                            <p className="text-sm text-muted">
                              Lịch sử: {group.replacedRows.length} lượt đã thay thế (không tính vào
                              tổng hiện hành)
                            </p>
                          )}
                        </div>
                      </th>

                      {matrixJudges.map((judge) => {
                        const existing = group.activeByJudgeId.get(judge.judgeId);
                        const replacedHere = group.replacedRows.filter(
                          (row) => row.judgeId === judge.judgeId,
                        );
                        const eligibility = team?.judging.eligibility[judge.judgeId];
                        const review = eligibility === "FACULTY_REVIEW_PENDING" &&
                          team &&
                          competitionId && (
                            <FacultyDecision
                              key={team.judging.memberIds.join(",")}
                              team={team}
                              competitionId={competitionId}
                              judgeId={judge.judgeId}
                              onSuccess={onMutationSuccess}
                              onRetry={onRetry}
                            />
                          );
                        if (existing) {
                          const statusInfo = describeAssignmentStatus(existing.status);
                          const scoreInfo = describeScoreStatus(existing.scoreStatus);
                          const overdue = isAssignmentOverdue(existing, serverNowMs);
                          const replaceable = canReplaceAssignment(existing);
                          const unlockable = canUnlockScore(existing);
                          return (
                            <td
                              key={judge.judgeId}
                              className="border-r border-border px-3 py-3 align-top last:border-r-0"
                            >
                              <div className="flex flex-col gap-1.5">
                                <StatusBadge
                                  status={statusInfo.badgeStatus}
                                  label={statusInfo.label}
                                />
                                {existing.scoreStatus !== null &&
                                  scoreInfo.label !== statusInfo.label && (
                                    <span className="text-sm text-muted">
                                      Bảng điểm: {scoreInfo.label}
                                    </span>
                                  )}
                                <span
                                  className={`flex items-center gap-1 text-sm ${overdue ? "font-semibold text-danger" : "text-muted"}`}
                                >
                                  <Icon name={overdue ? "alert" : "clock"} className="size-3.5" />
                                  <span>
                                    {overdue ? "Quá hạn: " : "Hạn: "}
                                    {formatJudgingDateTime(existing.dueAt)}
                                  </span>
                                </span>
                                {roundReplaceable && replaceable && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    className="relative mt-0.5 w-fit"
                                    onClick={() => onRequestReplace(existing, activeJudgeIds)}
                                  >
                                    Thay thế
                                    <span className="sr-only">
                                      {" "}
                                      {existing.judgeName} ở bài {existing.teamName}
                                    </span>
                                  </Button>
                                )}
                                {teams &&
                                  eligibility !== "ELIGIBLE" &&
                                  existing.status !== "LOCKED" && (
                                    <span className="text-sm text-warning">
                                      Chưa đủ điều kiện chấm
                                    </span>
                                  )}
                                {review}
                                {unlockable && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    className="mt-0.5 w-fit"
                                    onClick={() => onRequestUnlock(existing)}
                                  >
                                    Mở khóa
                                  </Button>
                                )}
                              </div>
                            </td>
                          );
                        }

                        if (!roundAssignable) {
                          return (
                            <td
                              key={judge.judgeId}
                              className="border-r border-border px-3 py-3 align-top text-muted last:border-r-0"
                            >
                              <div className="flex flex-col gap-1.5">
                                {replacedHere.length > 0 ? (
                                  <StatusBadge status="WITHDRAWN" label="Đã thay thế trước đó" />
                                ) : (
                                  "Không phân công"
                                )}
                                {roundReplaceable && review}
                              </div>
                            </td>
                          );
                        }

                        const checked = selectedIds.includes(judge.judgeId);

                        const selectionLockedReason = !judge.accepted
                          ? "Chưa chấp nhận lời mời"
                          : !judge.coiDeclared
                            ? "Chưa khai báo xung đột lợi ích"
                            : teams && eligibility !== "ELIGIBLE"
                              ? eligibility === "FACULTY_REVIEW_PENDING"
                                ? "Chờ rà soát theo khoa"
                                : eligibility === "COI_CONFLICT"
                                  ? "Xung đột lợi ích, từng cố vấn hoặc hướng dẫn đội"
                                  : "Chưa đủ điều kiện"
                              : !checked && selectedIds.length >= MAX_MANUAL_JUDGES_PER_BATCH
                                ? `Tối đa ${MAX_MANUAL_JUDGES_PER_BATCH} giám khảo mỗi lượt`
                                : null;

                        return (
                          <td
                            key={judge.judgeId}
                            className="border-r border-border px-3 py-3 align-top last:border-r-0"
                          >
                            <div className="flex flex-col gap-1.5">
                              {replacedHere.length > 0 && (
                                <StatusBadge status="WITHDRAWN" label="Đã thay thế trước đó" />
                              )}
                              <label className="flex min-h-target items-start gap-2 text-text">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={selectionLockedReason !== null || anyBusy}
                                  onChange={() =>
                                    toggleJudgeSelection(group.submissionId, judge.judgeId)
                                  }
                                  aria-label={`Chọn ${judge.displayName} cho bài ${group.teamName}`}
                                  className="mt-0.5 size-4 shrink-0 rounded-sm border border-border-control accent-primary disabled:cursor-not-allowed"
                                />
                                <span
                                  className={`text-sm ${selectionLockedReason !== null ? "text-muted" : "text-text"}`}
                                >
                                  {selectionLockedReason !== null
                                    ? selectionLockedReason
                                    : judge.hasDirectConflictNotes || judge.hasFacultyNotes
                                      ? "Chọn (hệ thống kiểm tra xung đột)"
                                      : "Chưa phân công"}
                                </span>
                              </label>
                              {review}
                            </div>
                          </td>
                        );
                      })}

                      {roundAssignable && (
                        <td className="px-3 py-3 align-top">
                          <div className="flex flex-col gap-2">
                            <Button
                              variant="primary"
                              size="sm"
                              className="whitespace-nowrap"
                              loading={manualBusy}
                              disabledReason={
                                manualBusy
                                  ? undefined
                                  : anyBusy
                                    ? "Đang lưu lượt khác"
                                    : selectedIds.length === 0
                                      ? "Chưa chọn giám khảo mới"
                                      : undefined
                              }
                              onClick={() =>
                                void handleAssignManual(group.submissionId, group.teamName)
                              }
                            >
                              Thêm phân công ({selectedIds.length})
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              className="whitespace-nowrap"
                              loading={autoBusy}
                              disabledReason={
                                autoBusy
                                  ? undefined
                                  : anyBusy
                                    ? "Đang lưu lượt khác"
                                    : !hasEnoughJudges
                                      ? `Chưa đủ ${MIN_JUDGES_PER_SUBMISSION} giám khảo hợp lệ cho bài này`
                                      : undefined
                              }
                              onClick={() =>
                                void handleAssignAuto(group.submissionId, group.teamName)
                              }
                            >
                              Phân công tự động
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <nav
            aria-label="Phân trang ma trận phân công"
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface px-4 py-3 text-sm"
          >
            <p className="text-muted tabular-nums">
              Hiển thị {fromRow}–{toRow} trong tổng số {meta.total} bài thi
              {meta.totalPages > 1 && ` · Trang ${meta.page}/${meta.totalPages}`}
            </p>
            {meta.totalPages > 1 && (
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabledReason={loading || meta.page <= 1 ? "Đang ở trang đầu" : undefined}
                  onClick={() => onChangePage(meta.page - 1)}
                >
                  Trang trước
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabledReason={
                    loading || meta.page >= meta.totalPages ? "Đang ở trang cuối" : undefined
                  }
                  onClick={() => onChangePage(meta.page + 1)}
                >
                  Trang sau
                </Button>
              </div>
            )}
          </nav>
        </>
      )}
    </section>
  );
}
