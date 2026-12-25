// Client gọi các API Hội đồng chấm (T-183: SC-28, SC-41) phía trình duyệt.
// Tái sử dụng ClientApiError, fetchSession và resetClientCsrfCache từ lib/teams/api-client
// để dùng chung bộ đệm CSRF và chuẩn xử lý lỗi của repository.
import type { ErrorBody } from "@ud-nexus/core";

import {
  ClientApiError,
  ensureCsrfToken,
  fetchSession,
  isClientApiError,
  resetClientCsrfCache,
  type FetchLike,
} from "@/lib/teams/api-client";
import { supportReference } from "@/lib/support-reference";

export { ClientApiError, isClientApiError, fetchSession, type FetchLike };

export type JudgeInvitationStatus = "PENDING" | "ACCEPTED" | "REVOKED" | "EXPIRED";
export type FacultyReviewStatus = "PENDING_REVIEW" | "CONFLICT" | "CLEARED";
export type JudgeAssignmentStatus = "ASSIGNED" | "IN_PROGRESS" | "LOCKED" | "REPLACED";
export type ScoreStatus = "DRAFT" | "LOCKED" | "UNLOCKED";
export type InvitationKind = "ORGANIZER_MEMBER" | "COMPETITION_STAFF" | "JUDGE" | "MENTOR";

export interface OrganizerCompetitionRound {
  readonly id: string;
  readonly seq: number;
  readonly name: string;
  readonly status: string;
  readonly opensAt: string;
  readonly deadlineAt: string;
  readonly judgingDeadlineAt: string | null;
  readonly mentoringEnabled: boolean;
  readonly mentorSessionsPerTeam: number | null;
}

export interface OrganizerCompetitionDetail {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly template: string;
  readonly status: string;
  readonly field: string | null;
  readonly registrationDeadline: string;
  readonly teamSizeMin: number;
  readonly teamSizeMax: number;
  readonly minUniversities: number;
  readonly rounds: readonly OrganizerCompetitionRound[];
}

export interface CreatedJudgeInvitation {
  readonly invitationId: string;
  readonly kind: "JUDGE";
  readonly competitionId: string;
  readonly status: "PENDING";
  readonly deliveryStatus: "PENDING";
  readonly expiresAt: string;
}

export interface CreateJudgeInvitationsResponse {
  readonly invitations: readonly CreatedJudgeInvitation[];
}

export interface JudgeFacultyReviewItem {
  readonly teamId: string;
  readonly status: FacultyReviewStatus;
  readonly reviewedAt: string | null;
  readonly reviewedById: string | null;
  readonly reason: string | null;
  readonly evidence: string | null;
  readonly reviewedMemberCount: number | null;
}

export interface CompetitionJudgeItem {
  readonly invitationId: string;
  readonly judgeId: string | null;
  readonly name: string | null;
  readonly invitationStatus: JudgeInvitationStatus;
  readonly coiDeclared: boolean;
  readonly conflictTeamIds: readonly string[];
  readonly conflictFaculties: readonly string[];
  readonly facultyReviews: readonly JudgeFacultyReviewItem[];
  readonly assignmentCount: number;
  /** Bài chưa khóa điểm trong cả cuộc thi; còn thì chưa rút giám khảo được. */
  readonly openAssignmentCount: number;
}

export interface RoundJudgeAssignmentRow {
  readonly assignmentId: string;
  readonly submissionId: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly judgeId: string;
  readonly judgeName: string;
  readonly status: JudgeAssignmentStatus;
  readonly dueAt: string | null;
  readonly scoreId: string | null;
  readonly scoreStatus: ScoreStatus | null;
}

export interface PaginationMeta {
  readonly page: number;
  readonly size: number;
  readonly total: number;
  readonly totalPages: number;
}

export interface RoundJudgeAssignmentsResponse {
  readonly data: readonly RoundJudgeAssignmentRow[];
  readonly meta: PaginationMeta;
}

export type AssignmentMode = "AUTO" | "MANUAL";

export interface AssignmentBatchItem {
  readonly submissionId: string;
  readonly judgeIds: readonly string[];
}

export interface CreateJudgeAssignmentsPayload {
  readonly mode: AssignmentMode;
  readonly assignments: readonly AssignmentBatchItem[];
}

export interface CreateJudgeAssignmentsResponse {
  readonly data: ReadonlyArray<{
    readonly submissionId: string;
    readonly judgeId: string;
    readonly assignmentId: string;
    readonly status: Exclude<JudgeAssignmentStatus, "REPLACED">;
  }>;
}

export interface ReplaceJudgeAssignmentResponse {
  readonly assignmentId: string;
  readonly status: "REPLACED";
  readonly replacedById: string;
  readonly replacement: {
    readonly assignmentId: string;
    readonly judgeId: string;
    readonly status: "ASSIGNED";
  };
}

export interface UnlockJudgeScoreResponse {
  readonly scoreId: string;
  readonly status: "UNLOCKED";
  readonly assignmentId: string;
  readonly assignmentStatus: "IN_PROGRESS";
}

export interface RevokeJudgeInvitationResponse {
  readonly invitationId: string;
  readonly status: "REVOKED";
}

export interface InvitationPreviewResponse {
  readonly kind: InvitationKind;
  readonly targetName: string;
  readonly expiresAt: string;
}

export interface AcceptInvitationResponse {
  readonly accepted: true;
}

export interface RequestOptions {
  readonly signal?: AbortSignal;
  readonly fetchImpl?: FetchLike;
  readonly onServerDate?: (serverDateIso: string) => void;
}

function parseServerDateHeader(response: Response): string | null {
  const raw = response.headers.get("date");
  if (raw === null || raw.trim() === "") return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function parseRetryAfterSeconds(
  response: Response,
  details: Record<string, unknown> | undefined,
): number | null {
  const fromDetails = details?.retryAfterSeconds;
  if (typeof fromDetails === "number" && Number.isFinite(fromDetails) && fromDetails > 0) {
    return Math.ceil(fromDetails);
  }
  const header = response.headers.get("retry-after");
  if (header !== null && /^\d+$/.test(header.trim())) {
    const parsed = Number(header.trim());
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

async function parseErrorResponse(response: Response): Promise<ClientApiError> {
  const headerCorrelation = response.headers.get("x-correlation-id");
  try {
    const body = (await response.json()) as Partial<ErrorBody>;
    if (typeof body.message === "string" && typeof body.errorCode === "string") {
      const details =
        typeof body.details === "object" && body.details !== null ? body.details : undefined;
      return new ClientApiError({
        statusCode: typeof body.statusCode === "number" ? body.statusCode : response.status,
        errorCode: body.errorCode,
        message: body.message,
        hint:
          typeof body.hint === "string" && body.hint.trim() !== ""
            ? body.hint
            : "Kiểm tra lại thông tin và thử lại.",
        correlationId: supportReference(body, response.status, headerCorrelation),
        retryAfterSeconds: parseRetryAfterSeconds(response, details),
        details,
      });
    }
  } catch {
    // Phản hồi không phải JSON theo hợp đồng.
  }

  return new ClientApiError({
    statusCode: response.status,
    errorCode: response.status === 401 ? "UNAUTHENTICATED" : "UNKNOWN_ERROR",
    message:
      response.status === 401 ? "Phiên đăng nhập đã hết hạn." : "Máy chủ phản hồi không hợp lệ.",
    hint:
      response.status === 401
        ? "Đăng nhập lại để tiếp tục thao tác."
        : "Tải lại trang hoặc thử lại sau ít phút.",
    correlationId: supportReference(null, response.status, headerCorrelation),
    retryAfterSeconds: parseRetryAfterSeconds(response, undefined),
  });
}

async function requestJson<T>(
  path: string,
  options: RequestOptions & {
    readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    readonly body?: unknown;
  } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const fetchImpl = options.fetchImpl ?? fetch;
  const isMutation = method !== "GET";

  const execute = async (csrfToken: string | null): Promise<Response> => {
    const headers = new Headers({ accept: "application/json" });
    if (options.body !== undefined) {
      headers.set("content-type", "application/json");
    }
    if (csrfToken !== null) {
      headers.set("x-csrf-token", csrfToken);
    }
    try {
      return await fetchImpl(path, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        headers,
        signal: options.signal,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch {
      throw new ClientApiError({
        statusCode: 0,
        errorCode: "NETWORK_ERROR",
        message: "Không thể kết nối tới máy chủ.",
        hint: "Kiểm tra kết nối mạng rồi thử lại.",
      });
    }
  };

  let csrfToken = isMutation ? await ensureCsrfToken(fetchImpl) : null;
  let response = await execute(csrfToken);

  if (isMutation && response.status === 403) {
    const firstError = await parseErrorResponse(response);
    if (firstError.errorCode === "CSRF_INVALID") {
      resetClientCsrfCache();
      csrfToken = await ensureCsrfToken(fetchImpl, true);
      response = await execute(csrfToken);
    } else {
      throw firstError;
    }
  }

  if (!response.ok) {
    if (response.status === 401) {
      resetClientCsrfCache();
    }
    throw await parseErrorResponse(response);
  }

  const serverDateIso = parseServerDateHeader(response);
  if (serverDateIso !== null) {
    options.onServerDate?.(serverDateIso);
  }
  return (await response.json()) as T;
}

/** API-164: Chi tiết cuộc thi trong phạm vi BTC (kèm danh sách vòng thi). */
export function getOrganizerCompetition(
  competitionId: string,
  options?: RequestOptions,
): Promise<OrganizerCompetitionDetail> {
  return requestJson<OrganizerCompetitionDetail>(
    `/api/v1/organizer/competitions/${encodeURIComponent(competitionId)}`,
    options,
  );
}

/** API-96: Mời một hoặc nhiều giám khảo bằng email. */
export function inviteJudges(
  competitionId: string,
  emails: readonly string[],
  options?: RequestOptions,
): Promise<CreateJudgeInvitationsResponse> {
  return requestJson<CreateJudgeInvitationsResponse>(
    `/api/v1/organizer/competitions/${encodeURIComponent(competitionId)}/judge-invitations`,
    { ...options, method: "POST", body: { emails } },
  );
}

/** API-97: Danh sách hội đồng chấm và tình trạng khai báo/rà soát COI. */
export function listCompetitionJudges(
  competitionId: string,
  options?: RequestOptions,
): Promise<readonly CompetitionJudgeItem[]> {
  return requestJson<readonly CompetitionJudgeItem[]>(
    `/api/v1/organizer/competitions/${encodeURIComponent(competitionId)}/judges`,
    options,
  );
}

/** API-168: Thu hồi lời mời hoặc rút giám khảo (bắt buộc nhập lý do). */
export function revokeJudgeInvitation(
  competitionId: string,
  invitationId: string,
  reason: string,
  options?: RequestOptions,
): Promise<RevokeJudgeInvitationResponse> {
  return requestJson<RevokeJudgeInvitationResponse>(
    `/api/v1/organizer/competitions/${encodeURIComponent(competitionId)}/invitations/${encodeURIComponent(invitationId)}/revoke`,
    { ...options, method: "POST", body: { reason } },
  );
}

/** API-165: Danh sách phân công giám khảo theo vòng, trạng thái và phân trang. */
export function listRoundJudgeAssignments(
  roundId: string,
  query: {
    readonly page?: number;
    readonly size?: number;
    readonly status?: JudgeAssignmentStatus | "";
  } = {},
  options?: RequestOptions,
): Promise<RoundJudgeAssignmentsResponse> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.size !== undefined) params.set("size", String(query.size));
  if (query.status) params.set("status", query.status);
  const qs = params.toString();
  return requestJson<RoundJudgeAssignmentsResponse>(
    `/api/v1/organizer/rounds/${encodeURIComponent(roundId)}/judge-assignments${qs ? `?${qs}` : ""}`,
    options,
  );
}

/** API-98: Tạo phân công giám khảo (AUTO hoặc MANUAL). */
export function createJudgeAssignments(
  roundId: string,
  payload: CreateJudgeAssignmentsPayload,
  options?: RequestOptions,
): Promise<CreateJudgeAssignmentsResponse> {
  return requestJson<CreateJudgeAssignmentsResponse>(
    `/api/v1/organizer/rounds/${encodeURIComponent(roundId)}/judge-assignments`,
    { ...options, method: "POST", body: payload },
  );
}

/** API-99: Thay giám khảo chưa khóa bảng điểm. */
export function replaceJudgeAssignment(
  assignmentId: string,
  payload: { readonly newJudgeId: string; readonly reason: string },
  options?: RequestOptions,
): Promise<ReplaceJudgeAssignmentResponse> {
  return requestJson<ReplaceJudgeAssignmentResponse>(
    `/api/v1/organizer/judge-assignments/${encodeURIComponent(assignmentId)}/replace`,
    { ...options, method: "POST", body: payload },
  );
}

/** API-100: Mở khóa bảng điểm (bắt buộc nhập lý do). */
export function unlockJudgeScore(
  scoreId: string,
  reason: string,
  options?: RequestOptions,
): Promise<UnlockJudgeScoreResponse> {
  return requestJson<UnlockJudgeScoreResponse>(
    `/api/v1/organizer/scores/${encodeURIComponent(scoreId)}/unlock`,
    { ...options, method: "POST", body: { reason } },
  );
}

/** API-166: Xem trước nội dung lời mời an toàn (không cần đăng nhập). */
export function previewInvitation(
  token: string,
  options?: RequestOptions,
): Promise<InvitationPreviewResponse> {
  return requestJson<InvitationPreviewResponse>(
    `/api/v1/invitations/${encodeURIComponent(token)}`,
    options,
  );
}

/** API-81: Chấp nhận lời mời (yêu cầu đăng nhập và CSRF). */
export function acceptInvitation(
  token: string,
  options?: RequestOptions,
): Promise<AcceptInvitationResponse> {
  return requestJson<AcceptInvitationResponse>(
    `/api/v1/invitations/${encodeURIComponent(token)}/accept`,
    { ...options, method: "POST" },
  );
}

/** API-204: Chấp nhận lời mời ngay trong ứng dụng, không cần token trong thư. */
export function acceptReceivedInvitation(
  invitationId: string,
  options?: RequestOptions,
): Promise<AcceptInvitationResponse> {
  return requestJson<AcceptInvitationResponse>(
    `/api/v1/me/invitations/${encodeURIComponent(invitationId)}/accept`,
    { ...options, method: "POST" },
  );
}

export interface MatrixTeam {
  teamId: string;
  name: string;
  submissionId: string | null;
  submissionStatus: string | null;
  judging: { memberIds: string[]; eligibility: Record<string, string> };
}

async function allPages<T>(
  fetchPage: (page: number) => Promise<{ data: readonly T[]; meta: PaginationMeta }>,
) {
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const result = await fetchPage(page);
    if (result.meta.page !== page) throw new Error("Trang dữ liệu không khớp");
    rows.push(...result.data);
    if (page >= result.meta.totalPages) return rows;
  }
}

// Phân trang theo bài sau khi đã lấy đủ lượt phân công, tránh cắt đôi một nhóm.
export async function listMatrix(
  competitionId: string,
  roundId: string,
  query: { page: number; size: number; status: JudgeAssignmentStatus | "" },
  options: RequestOptions,
) {
  const [teams, rows] = await Promise.all([
    allPages<MatrixTeam>((page) =>
      requestJson<{ data: MatrixTeam[]; meta: PaginationMeta }>(
        "/api/v1/organizer/competitions/" +
          encodeURIComponent(competitionId) +
          "/teams?judging=1&roundId=" +
          encodeURIComponent(roundId) +
          "&size=100&page=" +
          page,
        options,
      ),
    ),
    allPages<RoundJudgeAssignmentRow>((page) =>
      listRoundJudgeAssignments(roundId, { page, size: 100 }, options),
    ),
  ]);
  const matching = query.status ? rows.filter((r) => r.status === query.status) : rows;
  const bySubmission = new Map(matching.map((r) => [r.submissionId, r.teamId]));
  const candidates = teams.filter(
    (t) =>
      t.submissionId &&
      ["SUBMITTED", "LINK_FIX_REQUIRED", "UNDER_REVIEW"].includes(t.submissionStatus ?? "") &&
      (!query.status || bySubmission.get(t.submissionId) === t.teamId),
  );
  const ids = [...new Set([...bySubmission.keys(), ...candidates.map((t) => t.submissionId!)])];
  const totalPages = Math.ceil(ids.length / query.size);
  const page = Math.min(query.page, Math.max(1, totalPages));
  const visible = new Set(ids.slice((page - 1) * query.size, page * query.size));
  return {
    data: rows.filter((r) => visible.has(r.submissionId)),
    teams: candidates.filter(
      (t) =>
        visible.has(t.submissionId!) &&
        (!bySubmission.has(t.submissionId!) || bySubmission.get(t.submissionId!) === t.teamId),
    ),
    meta: { page, size: query.size, total: ids.length, totalPages },
  };
}

export function reviewFaculty(
  competitionId: string,
  judgeId: string,
  teamId: string,
  body: {
    status: "CLEARED" | "CONFLICT";
    reason: string;
    evidence: string;
    reviewedMemberIds: string[];
  },
) {
  return requestJson(
    "/api/v1/organizer/competitions/" +
      encodeURIComponent(competitionId) +
      "/judges/" +
      encodeURIComponent(judgeId) +
      "/teams/" +
      encodeURIComponent(teamId) +
      "/faculty-review",
    { method: "PUT", body },
  );
}
