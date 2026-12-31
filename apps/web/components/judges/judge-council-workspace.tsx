"use client";
// Màn hình chính SC-28: Hội đồng chấm (/organizer/competitions/[id]/judges).
// Tích hợp API-164, API-96, API-97, API-168, API-165, API-98, API-99, API-100.
import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import {
  Button,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  NotFoundState,
  StatusBadge,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import {
  getOrganizerCompetition,
  isClientApiError,
  listCompetitionJudges,
  listMatrix,
  type MatrixTeam,
  type CompetitionJudgeItem,
  type JudgeAssignmentStatus,
  type OrganizerCompetitionDetail,
  type PaginationMeta,
  type RoundJudgeAssignmentRow,
} from "@/lib/judging/api-client";
import { describeRoundStatus, formatJudgingDateTime } from "@/lib/judging/view-models";
import {
  choiceParam,
  pageParam,
  parseChoiceParam,
  parsePageParam,
  replaceUrlParams,
} from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import { OrganizerBreadcrumb } from "@/components/organizer/organizer-breadcrumb";
import { nextTabIndex } from "@/components/ui/tab-keys";
import { formatRoundLabel } from "@/lib/rounds/round-label";

import { AssignmentMatrix } from "./assignment-matrix";
import { JudgeCouncilTable } from "./judge-council-table";
import { ReplaceJudgeDialog, RevokeJudgeDialog, UnlockScoreDialog } from "./judge-dialogs";
import { JudgeInviteForm } from "./judge-invite-form";

export interface JudgeCouncilWorkspaceProps {
  readonly competitionId: string;
  readonly serverNowIso?: string;
}

type CouncilTab = "council" | "assign";
const TABS: readonly CouncilTab[] = ["council", "assign"];
const TAB_LABELS: Readonly<Record<CouncilTab, string>> = {
  council: "Hội đồng chấm",
  assign: "Phân công chấm",
};

const EMPTY_META: PaginationMeta = { page: 1, size: 50, total: 0, totalPages: 0 };

const ASSIGNMENT_STATUSES: readonly (JudgeAssignmentStatus | "")[] = [
  "",
  "ASSIGNED",
  "IN_PROGRESS",
  "LOCKED",
  "REPLACED",
];
const PAGE_SIZES: readonly string[] = ["20", "50", "100"];
const DEFAULT_PAGE_SIZE = "50";

/** Vòng trên đường dẫn nếu thuộc cuộc thi này, không thì vòng đang cần chấm, rồi vòng đầu. */
function preferredRoundId({ rounds }: OrganizerCompetitionDetail): string {
  const wanted = new URLSearchParams(window.location.search).get("round");
  const round =
    rounds.find((r) => r.id === wanted) ??
    rounds.find((r) => r.status === "JUDGING" || r.status === "CLOSED") ??
    rounds[0];
  return round?.id ?? "";
}

interface LoadErrorState {
  readonly statusCode: number;
  readonly message: string;
  readonly hint: string;
  readonly correlationId: string | null;
}

function toLoadError(error: unknown, fallbackMessage: string): LoadErrorState {
  if (isClientApiError(error)) {
    return {
      statusCode: error.statusCode,
      message: error.message,
      hint: error.hint,
      correlationId: error.correlationId,
    };
  }
  return {
    statusCode: 0,
    message: fallbackMessage,
    hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
    correlationId: null,
  };
}

export function JudgeCouncilWorkspace({ competitionId, serverNowIso }: JudgeCouncilWorkspaceProps) {
  const roundSelectId = useId();
  const [competition, setCompetition] = useState<OrganizerCompetitionDetail | null>(null);
  const [judges, setJudges] = useState<readonly CompetitionJudgeItem[]>([]);
  const [selectedRoundId, setSelectedRoundId] = useState<string>("");
  const [matrixTeams, setMatrixTeams] = useState<readonly MatrixTeam[]>([]);
  const [assignments, setAssignments] = useState<readonly RoundJudgeAssignmentRow[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>(EMPTY_META);
  const param = useUrlParams();
  const statusFilter = parseChoiceParam(param("status"), ASSIGNMENT_STATUSES, "");
  const page = parsePageParam(param("page"));
  const pageSize = Number(parseChoiceParam(param("size"), PAGE_SIZES, DEFAULT_PAGE_SIZE));

  const tabsId = useId();
  const activeTab = parseChoiceParam(param("tab"), TABS, "council");
  const selectTab = (tab: CouncilTab) => replaceUrlParams({ tab: choiceParam(tab, "council") });

  const [initialLoading, setInitialLoading] = useState(true);
  const [initialError, setInitialError] = useState<LoadErrorState | null>(null);
  const [assignmentsLoading, setAssignmentsLoading] = useState(false);
  const [assignmentsError, setAssignmentsError] = useState<LoadErrorState | null>(null);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [serverNowMs, setServerNowMs] = useState<number>(() => {
    const parsed = serverNowIso ? Date.parse(serverNowIso) : Number.NaN;
    return Number.isFinite(parsed) ? parsed : Date.now();
  });

  const [revokeTarget, setRevokeTarget] = useState<CompetitionJudgeItem | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<{
    readonly assignment: RoundJudgeAssignmentRow;
    readonly activeJudgeIds: ReadonlySet<string>;
  } | null>(null);
  const [unlockTarget, setUnlockTarget] = useState<RoundJudgeAssignmentRow | null>(null);

  const coreSeqRef = useRef(0);
  const assignmentsSeqRef = useRef(0);

  const handleServerDate = useCallback((iso: string) => {
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed)) {
      setServerNowMs(parsed);
    }
  }, []);

  const loadCoreData = useCallback(
    async (options: { readonly resetRound?: boolean } = {}) => {
      const seq = ++coreSeqRef.current;
      setInitialLoading(true);
      setInitialError(null);
      try {
        const [comp, judgeList] = await Promise.all([
          getOrganizerCompetition(competitionId, { onServerDate: handleServerDate }),
          listCompetitionJudges(competitionId, { onServerDate: handleServerDate }),
        ]);
        if (seq !== coreSeqRef.current) return;
        setCompetition(comp);
        setJudges(judgeList);
        setSelectedRoundId((current) => {
          if (!options.resetRound && current && comp.rounds.some((r) => r.id === current)) {
            return current;
          }
          return preferredRoundId(comp);
        });
      } catch (error: unknown) {
        if (seq !== coreSeqRef.current) return;
        setCompetition(null);
        setJudges([]);
        setInitialError(toLoadError(error, "Không tải được thông tin cuộc thi và Hội đồng chấm."));
      } finally {
        if (seq === coreSeqRef.current) {
          setInitialLoading(false);
        }
      }
    },
    [competitionId, handleServerDate],
  );

  const refreshJudgesOnly = useCallback(async () => {
    const seq = ++coreSeqRef.current;
    try {
      const judgeList = await listCompetitionJudges(competitionId, {
        onServerDate: handleServerDate,
      });
      if (seq !== coreSeqRef.current) return;
      setJudges(judgeList);
    } catch (error: unknown) {
      if (seq !== coreSeqRef.current) return;
      setInitialError(toLoadError(error, "Không làm mới được danh sách Hội đồng chấm."));
    }
  }, [competitionId, handleServerDate]);

  const loadAssignments = useCallback(
    async (
      roundId: string,
      nextPage: number,
      nextSize: number,
      nextStatus: JudgeAssignmentStatus | "",
    ) => {
      const seq = ++assignmentsSeqRef.current;
      if (!roundId) {
        setMatrixTeams([]);
        setAssignments([]);
        setMeta({ ...EMPTY_META, size: nextSize });
        setAssignmentsLoading(false);
        setAssignmentsError(null);
        return;
      }
      setAssignmentsLoading(true);
      setAssignmentsError(null);
      try {
        const res = await listMatrix(
          competitionId,
          roundId,
          { page: nextPage, size: nextSize, status: nextStatus },
          { onServerDate: handleServerDate },
        );
        if (seq !== assignmentsSeqRef.current) return;
        setMatrixTeams(res.teams);
        setAssignments(res.data);
        setMeta(res.meta);
      } catch (error: unknown) {
        if (seq !== assignmentsSeqRef.current) return;
        setMatrixTeams([]);
        setAssignments([]);
        setMeta({ ...EMPTY_META, size: nextSize });
        setAssignmentsError(toLoadError(error, "Không tải được ma trận phân công của vòng thi."));
      } finally {
        if (seq === assignmentsSeqRef.current) {
          setAssignmentsLoading(false);
        }
      }
    },
    [competitionId, handleServerDate],
  );

  useEffect(() => {
    const seq = ++coreSeqRef.current;
    void Promise.all([
      getOrganizerCompetition(competitionId, { onServerDate: handleServerDate }),
      listCompetitionJudges(competitionId, { onServerDate: handleServerDate }),
    ])
      .then(([comp, judgeList]) => {
        if (seq !== coreSeqRef.current) return;
        setCompetition(comp);
        setJudges(judgeList);
        setInitialError(null);
        setSelectedRoundId(() => {
          return preferredRoundId(comp);
        });
        setInitialLoading(false);
      })
      .catch((error: unknown) => {
        if (seq !== coreSeqRef.current) return;
        setCompetition(null);
        setJudges([]);
        setInitialError(toLoadError(error, "Không tải được thông tin cuộc thi và Hội đồng chấm."));
        setInitialLoading(false);
      });
  }, [competitionId, handleServerDate]);

  useEffect(() => {
    if (!selectedRoundId) return;
    const seq = ++assignmentsSeqRef.current;
    void listMatrix(
      competitionId,
      selectedRoundId,
      { page, size: pageSize, status: statusFilter },
      { onServerDate: handleServerDate },
    )
      .then((res) => {
        if (seq !== assignmentsSeqRef.current) return;
        setMatrixTeams(res.teams);
        setAssignments(res.data);
        setMeta(res.meta);
        setAssignmentsError(null);
        setAssignmentsLoading(false);
      })
      .catch((error: unknown) => {
        if (seq !== assignmentsSeqRef.current) return;
        setMatrixTeams([]);
        setAssignments([]);
        setMeta({ ...EMPTY_META, size: pageSize });
        setAssignmentsError(toLoadError(error, "Không tải được ma trận phân công của vòng thi."));
        setAssignmentsLoading(false);
      });
  }, [competitionId, selectedRoundId, page, pageSize, statusFilter, handleServerDate]);

  const activeRound = useMemo(
    () => competition?.rounds.find((round) => round.id === selectedRoundId) ?? null,
    [competition, selectedRoundId],
  );

  const summary = useMemo(() => {
    let accepted = 0;
    let pending = 0;
    let coiMissing = 0;
    let pendingFaculty = 0;
    for (const judge of judges) {
      if (judge.invitationStatus === "ACCEPTED") {
        accepted += 1;
        if (!judge.coiDeclared) coiMissing += 1;
      } else if (judge.invitationStatus === "PENDING") {
        pending += 1;
      }
      pendingFaculty += judge.facultyReviews.filter((r) => r.status === "PENDING_REVIEW").length;
    }
    return { accepted, pending, coiMissing, pendingFaculty };
  }, [judges]);

  const handleRoundChange = (nextRoundId: string) => {
    setFeedback(null);
    setSelectedRoundId(nextRoundId);
    setMatrixTeams([]);
    setAssignments([]);
    setMeta({ ...EMPTY_META, size: pageSize });
    replaceUrlParams({ round: nextRoundId, status: "", page: "" });
    setAssignmentsLoading(nextRoundId !== "");
  };

  const handleMutationSuccess = (message: string) => {
    setFeedback(message);
    void refreshJudgesOnly();
    if (selectedRoundId) {
      void loadAssignments(selectedRoundId, page, pageSize, statusFilter);
    }
  };

  if (initialLoading) {
    return (
      <div className="flex flex-col gap-6">
        <LoadingSkeleton variant="card" />
        <LoadingSkeleton variant="table" />
      </div>
    );
  }

  if (initialError !== null && competition === null) {
    if (initialError.statusCode === 404) {
      return (
        <NotFoundState
          title="Không tìm thấy cuộc thi"
          description="Cuộc thi không tồn tại hoặc tài khoản của bạn không thuộc Ban tổ chức cuộc thi này."
          backHref="/organizer"
          backLabel="Quay về Ban tổ chức"
        />
      );
    }
    return (
      <div className="flex flex-col gap-4">
        <ErrorAlert
          title="Không tải được trang Hội đồng chấm"
          message={initialError.message}
          hint={initialError.hint}
          correlationId={initialError.correlationId}
          onRetry={() => void loadCoreData({ resetRound: false })}
        />
        <Link href="/organizer" className={actionStyles("secondary", "sm")}>
          Quay về Ban tổ chức
        </Link>
      </div>
    );
  }

  // Đã công bố kết quả cuối cùng thì Hội đồng chấm chỉ còn để xem lại.
  const canInvite =
    competition !== null &&
    competition.status !== "RESULTS_PUBLISHED" &&
    competition.status !== "ARCHIVED";

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 rounded-lg border border-border bg-hero p-5 sm:p-6">
        <OrganizerBreadcrumb
          competition={{ id: competitionId, title: competition?.title ?? "Cuộc thi" }}
          current="Hội đồng chấm"
        />

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <h1 className="text-2xl font-semibold text-text sm:text-3xl">Hội đồng chấm</h1>
            {competition !== null && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <StatusBadge status={competition.status} />
                {competition.status !== "DRAFT" && (
                  <Link
                    href={`/competitions/${competition.slug}`}
                    className="text-sm font-medium text-primary hover:underline"
                  >
                    Xem trang cuộc thi công khai
                  </Link>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setFeedback(null);
                void loadCoreData();
                if (selectedRoundId) {
                  void loadAssignments(selectedRoundId, page, pageSize, statusFilter);
                }
              }}
            >
              Làm mới dữ liệu
            </Button>
            {canInvite && (
              <Button
                variant="cta"
                aria-expanded={inviteOpen}
                onClick={() => {
                  setFeedback(null);
                  setInviteOpen((open) => !open);
                  selectTab("council");
                }}
              >
                {inviteOpen ? "Đóng biểu mẫu mời" : "Mời giám khảo"}
              </Button>
            )}
          </div>
        </div>
      </header>

      {feedback !== null && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start justify-between gap-3 rounded-md border border-success bg-success-subtle px-4 py-3 text-sm text-text"
        >
          <p className="flex items-start gap-2">
            <Icon name="check" className="mt-0.5 text-success" />
            <span>{feedback}</span>
          </p>
          <Button variant="text" size="sm" onClick={() => setFeedback(null)}>
            Ẩn
          </Button>
        </div>
      )}

      {inviteOpen && canInvite && activeTab === "council" && (
        <JudgeInviteForm
          competitionId={competitionId}
          onClose={() => setInviteOpen(false)}
          onSuccess={(invitations) => {
            setFeedback(
              `Đã gửi ${invitations.length} lời mời giám khảo. Danh sách Hội đồng chấm đã được cập nhật.`,
            );
            void refreshJudgesOnly();
          }}
        />
      )}

      {summary.pendingFaculty > 0 && (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-md border border-warning-strong bg-warning-subtle p-4 text-sm text-warning"
        >
          <Icon name="alert" className="mt-0.5 shrink-0" />
          <p>
            Hiện có <strong>{summary.pendingFaculty}</strong> cặp giám khảo–đội đang chờ hoàn tất rà
            soát xung đột lợi ích theo khoa.
          </p>
        </div>
      )}

      <div
        role="tablist"
        aria-label="Hội đồng chấm và phân công"
        className="flex flex-wrap gap-2 border-b border-border"
      >
        {TABS.map((tab, index) => (
          <button
            key={tab}
            id={`${tabsId}-${tab}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            aria-controls={`${tabsId}-panel`}
            tabIndex={activeTab === tab ? 0 : -1}
            className="min-h-touch border-b-2 border-transparent px-4 font-medium text-text aria-selected:border-primary aria-selected:text-primary"
            onClick={() => selectTab(tab)}
            onKeyDown={(event) => {
              const next = nextTabIndex(event.key, index, TABS.length);
              const nextTab = next === null ? undefined : TABS[next];
              if (nextTab === undefined) return;
              event.preventDefault();
              selectTab(nextTab);
              document.getElementById(`${tabsId}-${nextTab}`)?.focus();
            }}
          >
            {TAB_LABELS[tab]}
          </button>
        ))}
      </div>

      <div
        id={`${tabsId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-${activeTab}`}
        tabIndex={0}
        className="flex min-w-0 flex-col gap-6"
      >
        {activeTab === "council" ? (
          <>
            <section aria-label="Tóm tắt Hội đồng chấm" className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-surface p-4">
                <p className="text-sm text-muted">Giám khảo hiện tại</p>
                <p className="mt-1 text-2xl font-semibold text-text tabular-nums">
                  {summary.accepted}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-4">
                <p className="text-sm text-muted">Lời mời đang chờ</p>
                <p className="mt-1 text-2xl font-semibold text-text tabular-nums">
                  {summary.pending}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-4">
                <p className="text-sm text-muted">Giám khảo chưa khai báo xung đột</p>
                <p className="mt-1 text-2xl font-semibold text-text tabular-nums">
                  {summary.coiMissing}
                </p>
              </div>
            </section>
            <JudgeCouncilTable
              judges={judges}
              onRequestRevoke={(judge) => {
                setFeedback(null);
                setRevokeTarget(judge);
              }}
            />
          </>
        ) : (
          <>
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex min-w-60 flex-col gap-1.5">
                  <label htmlFor={roundSelectId} className="font-medium text-text">
                    Chọn vòng thi
                  </label>
                  <select
                    id={roundSelectId}
                    value={selectedRoundId}
                    disabled={!competition || competition.rounds.length === 0}
                    onChange={(event) => handleRoundChange(event.target.value)}
                    className="min-h-touch rounded-md border border-border-control bg-surface px-3 text-base text-text focus:border-primary disabled:cursor-not-allowed disabled:bg-surface-sunken"
                  >
                    {!competition || competition.rounds.length === 0 ? (
                      <option value="">Cuộc thi chưa có vòng thi</option>
                    ) : (
                      competition.rounds.map((round) => (
                        <option key={round.id} value={round.id}>
                          {formatRoundLabel(round.seq, round.name)} —{" "}
                          {describeRoundStatus(round.status)}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                {activeRound !== null && (
                  <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
                    <StatusBadge
                      status={activeRound.status}
                      label={describeRoundStatus(activeRound.status)}
                    />
                    <span className="flex items-center gap-1.5">
                      <Icon name="clock" className="size-4" />
                      <span>Hạn chấm: {formatJudgingDateTime(activeRound.judgingDeadlineAt)}</span>
                    </span>
                  </div>
                )}
              </div>
            </div>

            <AssignmentMatrix
              round={activeRound}
              judges={judges}
              competitionId={competitionId}
              teams={matrixTeams}
              assignments={assignments}
              meta={meta}
              statusFilter={statusFilter}
              pageSize={pageSize}
              loading={assignmentsLoading}
              error={assignmentsError}
              serverNowMs={serverNowMs}
              onChangeStatusFilter={(nextStatus) => {
                replaceUrlParams({ status: nextStatus, page: "" });
                if (selectedRoundId) setAssignmentsLoading(true);
              }}
              onChangePage={(nextPage) => {
                replaceUrlParams({ page: pageParam(nextPage) });
                if (selectedRoundId) setAssignmentsLoading(true);
              }}
              onChangePageSize={(nextSize) => {
                replaceUrlParams({
                  size: choiceParam(String(nextSize), DEFAULT_PAGE_SIZE),
                  page: "",
                });
                if (selectedRoundId) setAssignmentsLoading(true);
              }}
              onRetry={() => {
                if (selectedRoundId) {
                  void loadAssignments(selectedRoundId, page, pageSize, statusFilter);
                }
              }}
              onMutationSuccess={handleMutationSuccess}
              onRequestReplace={(assignment, activeJudgeIds) => {
                setFeedback(null);
                setReplaceTarget({ assignment, activeJudgeIds });
              }}
              onRequestUnlock={(assignment) => {
                setFeedback(null);
                setUnlockTarget(assignment);
              }}
            />
          </>
        )}
      </div>

      <RevokeJudgeDialog
        competitionId={competitionId}
        judge={revokeTarget}
        onClose={() => setRevokeTarget(null)}
        onSuccess={handleMutationSuccess}
      />

      <ReplaceJudgeDialog
        assignment={replaceTarget?.assignment ?? null}
        judges={judges}
        activeJudgeIdsOnSubmission={replaceTarget?.activeJudgeIds ?? new Set()}
        onClose={() => setReplaceTarget(null)}
        onSuccess={handleMutationSuccess}
      />

      <UnlockScoreDialog
        assignment={unlockTarget}
        onClose={() => setUnlockTarget(null)}
        onSuccess={handleMutationSuccess}
      />
    </div>
  );
}
