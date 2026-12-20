export type JudgeAssignmentStatus = "ASSIGNED" | "IN_PROGRESS" | "LOCKED";
export type JudgeScoreStatus = "DRAFT" | "UNLOCKED" | "LOCKED";
export type JudgeAssignmentStatusFilter = "" | JudgeAssignmentStatus;

export interface JudgeAssignmentListItem {
  readonly assignmentId: string;
  readonly competitionId: string;
  readonly competitionName: string;
  readonly roundId: string;
  readonly roundName: string;
  readonly submissionId: string;
  readonly teamName: string;
  readonly assignmentStatus: JudgeAssignmentStatus;
  readonly scoreStatus: JudgeScoreStatus | null;
  readonly judgingDeadlineAt: string | null;
  readonly linkWarning: boolean;
}

export interface JudgeAssignmentsMeta {
  readonly page: number;
  readonly size: number;
  readonly total: number;
  readonly totalPages: number;
}

export interface JudgeAssignmentListResponse {
  readonly data: readonly JudgeAssignmentListItem[];
  readonly meta: JudgeAssignmentsMeta;
}

export interface JudgeAssignmentFilters {
  readonly competitionId: string;
  readonly roundId: string;
  readonly status: JudgeAssignmentStatusFilter;
}

export interface CompetitionOption {
  readonly id: string;
  readonly name: string;
}

export interface RoundOption {
  readonly id: string;
  readonly name: string;
  readonly competitionId: string;
  readonly competitionName: string;
}

export type DeadlineUrgency = "none" | "normal" | "soon" | "overdue";

export interface FormattedDeadline {
  readonly label: string;
  readonly urgency: DeadlineUrgency;
  readonly urgencyLabel: string | null;
}

export const ASSIGNMENT_PAGE_SIZE = 20;
export const FACET_PAGE_SIZE = 100;
export const MAX_FACET_PAGES = 10_000;

export const ASSIGNMENT_STATUS_OPTIONS: readonly {
  readonly value: JudgeAssignmentStatusFilter;
  readonly label: string;
}[] = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "ASSIGNED", label: "Chưa chấm" },
  { value: "IN_PROGRESS", label: "Đang chấm" },
  { value: "LOCKED", label: "Đã khóa" },
];

export function describeAssignmentStatus(status: JudgeAssignmentStatus): {
  readonly badgeStatus: string;
  readonly label: string;
} {
  switch (status) {
    case "ASSIGNED":
      return { badgeStatus: "PENDING", label: "Chưa chấm" };
    case "IN_PROGRESS":
      return { badgeStatus: "JUDGING", label: "Đang chấm" };
    case "LOCKED":
      return { badgeStatus: "LOCKED", label: "Đã khóa" };
  }
}

export function buildJudgeAssignmentsQuery(
  filters: JudgeAssignmentFilters,
  page: number,
  size: number = ASSIGNMENT_PAGE_SIZE,
): string {
  const params = new URLSearchParams();
  if (filters.competitionId) params.set("competitionId", filters.competitionId);
  if (filters.roundId) params.set("roundId", filters.roundId);
  if (filters.status) params.set("status", filters.status);
  params.set("page", String(Math.max(1, Math.trunc(page))));
  params.set("size", String(Math.max(1, Math.trunc(size))));
  return params.toString();
}

export function buildJudgeAssignmentsUrlParams(
  filters: JudgeAssignmentFilters,
  page: number,
): string {
  const params = new URLSearchParams();
  if (filters.competitionId) params.set("competitionId", filters.competitionId);
  if (filters.roundId) params.set("roundId", filters.roundId);
  if (filters.status) params.set("status", filters.status);
  if (page > 1) params.set("page", String(Math.trunc(page)));
  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

export function hasActiveAssignmentFilters(filters: JudgeAssignmentFilters): boolean {
  return Boolean(filters.competitionId || filters.roundId || filters.status);
}

export function mergeCompetitionOptions(
  existing: readonly CompetitionOption[],
  items: readonly JudgeAssignmentListItem[],
): CompetitionOption[] {
  const map = new Map<string, CompetitionOption>();
  for (const option of existing) map.set(option.id, option);
  for (const item of items) {
    map.set(item.competitionId, { id: item.competitionId, name: item.competitionName });
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

export function mergeRoundOptions(
  existing: readonly RoundOption[],
  items: readonly JudgeAssignmentListItem[],
): RoundOption[] {
  const map = new Map<string, RoundOption>();
  for (const option of existing) map.set(option.id, option);
  for (const item of items) {
    map.set(item.roundId, {
      id: item.roundId,
      name: item.roundName,
      competitionId: item.competitionId,
      competitionName: item.competitionName,
    });
  }
  return [...map.values()].sort((a, b) => {
    const byCompetition = a.competitionName.localeCompare(b.competitionName, "vi");
    return byCompetition !== 0 ? byCompetition : a.name.localeCompare(b.name, "vi");
  });
}

export function scopeRoundOptions(
  rounds: readonly RoundOption[],
  competitionId: string,
): RoundOption[] {
  if (!competitionId) return [...rounds];
  return rounds.filter((round) => round.competitionId === competitionId);
}

const SOON_THRESHOLD_MS = 24 * 60 * 60 * 1000;

const deadlineFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Ho_Chi_Minh",
});

export function formatJudgingDeadline(
  iso: string | null,
  status: JudgeAssignmentStatus,
  nowMs: number = Date.now(),
): FormattedDeadline {
  if (!iso) {
    return { label: "Chưa đặt hạn", urgency: "none", urgencyLabel: null };
  }
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) {
    return { label: "Chưa đặt hạn", urgency: "none", urgencyLabel: null };
  }
  const label = deadlineFormatter.format(new Date(ms));
  if (status === "LOCKED") {
    return { label, urgency: "normal", urgencyLabel: null };
  }
  const remaining = ms - nowMs;
  if (remaining <= 0) {
    return { label, urgency: "overdue", urgencyLabel: "Đã quá hạn chấm" };
  }
  if (remaining <= SOON_THRESHOLD_MS) {
    return { label, urgency: "soon", urgencyLabel: "Sắp đến hạn" };
  }
  return { label, urgency: "normal", urgencyLabel: null };
}

export function summarizeAssignments(items: readonly JudgeAssignmentListItem[]) {
  let unassigned = 0;
  let inProgress = 0;
  let locked = 0;
  let linkWarnings = 0;
  for (const item of items) {
    if (item.assignmentStatus === "ASSIGNED") unassigned += 1;
    else if (item.assignmentStatus === "IN_PROGRESS") inProgress += 1;
    else if (item.assignmentStatus === "LOCKED") locked += 1;
    if (item.linkWarning) linkWarnings += 1;
  }
  return { total: items.length, unassigned, inProgress, locked, linkWarnings };
}

export async function collectJudgeAssignmentFacets(
  fetchPage: (queryString: string, signal?: AbortSignal) => Promise<JudgeAssignmentListResponse>,
  options: {
    readonly pageSize?: number;
    readonly signal?: AbortSignal;
  } = {},
): Promise<{
  readonly competitions: CompetitionOption[];
  readonly rounds: RoundOption[];
}> {
  const rawPageSize = options.pageSize ?? FACET_PAGE_SIZE;
  if (!Number.isInteger(rawPageSize) || rawPageSize < 1 || rawPageSize > FACET_PAGE_SIZE) {
    throw new Error(`Kích thước trang bộ lọc không hợp lệ: ${rawPageSize}`);
  }
  const signal = options.signal;
  const isAborted = () => Boolean(signal?.aborted);
  let competitions: CompetitionOption[] = [];
  let rounds: RoundOption[] = [];

  if (isAborted()) return { competitions, rounds };

  const firstQuery = buildJudgeAssignmentsQuery(
    { competitionId: "", roundId: "", status: "" },
    1,
    rawPageSize,
  );
  const firstPage = await fetchPage(firstQuery, signal);
  if (isAborted()) return { competitions, rounds };

  const totalPages = firstPage.meta.totalPages;
  if (!Number.isInteger(totalPages) || totalPages < 0 || totalPages > MAX_FACET_PAGES) {
    throw new Error(`Số trang bộ lọc vượt giới hạn cho phép: ${totalPages}`);
  }

  competitions = mergeCompetitionOptions(competitions, firstPage.data);
  rounds = mergeRoundOptions(rounds, firstPage.data);

  for (let currentPage = 2; currentPage <= totalPages; currentPage += 1) {
    if (isAborted()) return { competitions, rounds };
    const nextQuery = buildJudgeAssignmentsQuery(
      { competitionId: "", roundId: "", status: "" },
      currentPage,
      rawPageSize,
    );
    const nextPage = await fetchPage(nextQuery, signal);
    if (isAborted()) return { competitions, rounds };
    competitions = mergeCompetitionOptions(competitions, nextPage.data);
    rounds = mergeRoundOptions(rounds, nextPage.data);
  }

  return { competitions, rounds };
}
