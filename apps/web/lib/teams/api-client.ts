// API client trình duyệt cho luồng Không gian đội & Xác minh sinh viên (T-052).
// Tái sử dụng kiểu từ lược đồ Zod và @ud-nexus/core hiện có của API-03, API-04, API-08, API-15, API-16,
// API-21..25, API-133, API-134; tự nạp X-CSRF-Token và thử lại đúng 1 lần khi CSRF_INVALID.
import {
  CONSENT_POLICY_VERSION,
  type ConsentPurpose,
  type ErrorBody,
  type ErrorCode,
  type SystemRole,
  type TeamEligibilityReason,
  type TeamEligibilityStatus,
  type TeamMemberRole,
  type TeamSource,
  type TeamStatus,
} from "@ud-nexus/core";
import type { z } from "zod";

import type { competitionCardSchema } from "@/lib/competitions/endpoints";
import type { universityItemSchema } from "@/lib/me/endpoints";
import { supportReference } from "@/lib/support-reference";

import { clearAllOneTimeInviteLinks } from "./invite-link-storage";
import { isCompetitionRegistrationClosed } from "./view-models";

export type VerificationStatus = "DOMAIN_VERIFIED" | "UNVERIFIED" | "MANUALLY_VERIFIED";
export type AccountStatus = "ACTIVE" | "ANON_RESTRICTED" | "SUSPENDED";

export interface SessionInfo {
  readonly user: {
    readonly id: string;
    readonly email: string;
    readonly fullName: string;
    readonly universityId: string | null;
    readonly schoolEmail: string | null;
  };
  readonly roles: {
    readonly system: SystemRole;
    readonly organizerUnits: ReadonlyArray<{
      readonly organizerUnitId: string;
      readonly role: "LEAD" | "COLLABORATOR";
    }>;
  };
  readonly verificationStatus: VerificationStatus;
  readonly accountStatus: AccountStatus;
  readonly sessionScope: "FULL" | "SUSPENDED_APPEAL_ONLY";
  readonly csrfToken: string;
  readonly expiresAt: string;
  readonly idleTimeoutMinutes: number | null;
  readonly consentRequired: boolean;
}

export interface ConsentsResponse {
  readonly consents: ReadonlyArray<{
    readonly purpose: ConsentPurpose;
    readonly termsVersion: string;
    readonly grantedAt: string;
  }>;
}

export type UniversityItem = z.output<typeof universityItemSchema>;
export type CompetitionItem = z.output<typeof competitionCardSchema>;

export interface CompetitionListResponse {
  readonly data: readonly CompetitionItem[];
  readonly meta: {
    readonly page: number;
    readonly size: number;
    readonly total: number;
    readonly totalPages: number;
  };
}

export interface CreateTeamResponse {
  readonly teamId: string;
  readonly status: TeamEligibilityStatus;
  readonly inviteCode: string;
  readonly inviteLink: string;
  readonly inviteExpiresAt: string;
}

export interface TeamMemberItem {
  readonly userId: string;
  readonly fullName: string;
  readonly role: TeamMemberRole;
  readonly verificationStatus: VerificationStatus;
  readonly university: {
    readonly id: string;
    readonly code: string;
    readonly name: string;
  };
  readonly joinedAt: string;
}

export interface TeamSpaceData {
  readonly teamId: string;
  readonly name: string;
  readonly status: TeamStatus;
  readonly source: TeamSource;
  readonly neededAxis: string | null;
  readonly projectSummary: string | null;
  readonly myRole: TeamMemberRole;
  readonly competition: {
    readonly id: string;
    readonly slug: string;
    readonly title: string;
    readonly status: string;
    readonly registrationDeadline: string;
    readonly minTeamSize: number;
    readonly maxTeamSize: number;
    readonly minUniversities: number;
  };
  readonly eligibility: {
    readonly eligible: boolean;
    readonly status: TeamEligibilityStatus;
    readonly memberCount: number;
    readonly universityCount: number;
    readonly teamSizeOk: boolean;
    readonly interSchoolOk: boolean;
    readonly hasOpenSlot: boolean;
    readonly reasons: readonly TeamEligibilityReason[];
  };
  readonly currentRound: {
    readonly id: string;
    readonly seq: number;
    readonly name: string;
    readonly status: string;
    readonly opensAt: string;
    readonly submissionDeadline: string;
    /** Đội đã nộp bài chính thức ở vòng này. */
    readonly hasOfficialSubmission: boolean;
  } | null;
  readonly members: readonly TeamMemberItem[];
  readonly invite: {
    readonly code: string;
    readonly expiresAt: string;
    readonly isExpired: boolean;
    readonly hasInviteLink: boolean;
  } | null;
  /** Kênh Bảng tin đã sinh ra đội; chỉ hai người trong kênh nhận được. */
  readonly sourceConnectionId?: string | null;
}

export interface RegenerateInviteResponse {
  readonly teamId: string;
  readonly inviteCode: string;
  readonly inviteLink: string;
  readonly inviteExpiresAt: string;
}

export interface JoinTeamResponse {
  readonly teamId: string;
  readonly status: TeamEligibilityStatus;
}

export type JoinTeamByLinkResponse = JoinTeamResponse;

export interface UpdateStudentIdentityResponse {
  readonly universityId: string;
  readonly studentCode: string;
  readonly verificationStatus: "UNVERIFIED";
}

export interface RequestSchoolEmailOtpResponse {
  readonly expiresInSeconds: number;
  readonly resendAfterSeconds: number;
}

export interface VerifySchoolEmailOtpResponse {
  readonly universityId: string;
  readonly schoolEmail: string;
  readonly verificationStatus: "DOMAIN_VERIFIED";
  readonly verifiedAt: string;
  readonly systemRole: SystemRole;
}

export interface FieldValidationIssue {
  readonly location?: string;
  readonly field: string;
  readonly message: string;
}

export class ClientApiError extends Error {
  readonly statusCode: number;
  readonly errorCode: ErrorCode | "NETWORK_ERROR" | "UNKNOWN_ERROR";
  readonly hint: string;
  readonly correlationId: string | null;
  readonly retryAfterSeconds: number | null;
  readonly fieldErrors: readonly FieldValidationIssue[];
  readonly details: Record<string, unknown> | undefined;

  constructor(params: {
    readonly statusCode: number;
    readonly errorCode: ErrorCode | "NETWORK_ERROR" | "UNKNOWN_ERROR";
    readonly message: string;
    readonly hint: string;
    readonly correlationId?: string | null;
    readonly retryAfterSeconds?: number | null;
    readonly fieldErrors?: readonly FieldValidationIssue[];
    readonly details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = "ClientApiError";
    this.statusCode = params.statusCode;
    this.errorCode = params.errorCode;
    this.hint = params.hint;
    this.correlationId = params.correlationId ?? null;
    this.retryAfterSeconds = params.retryAfterSeconds ?? null;
    this.fieldErrors = params.fieldErrors ?? [];
    this.details = params.details;
  }
}

export function isClientApiError(error: unknown): error is ClientApiError {
  return error instanceof ClientApiError;
}

export type FetchLike = typeof fetch;

let cachedCsrfToken: string | null = null;
let inflightSessionPromise: Promise<SessionInfo> | null = null;

/** Xóa bộ đệm CSRF (dùng khi phiên thay đổi hoặc trong unit test). */
export function resetClientCsrfCache(): void {
  cachedCsrfToken = null;
  inflightSessionPromise = null;
}

function parseFieldIssues(details: Record<string, unknown> | undefined): FieldValidationIssue[] {
  const raw = details?.fields;
  if (!Array.isArray(raw)) return [];
  const issues: FieldValidationIssue[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.message !== "string") continue;
    issues.push({
      location: typeof record.location === "string" ? record.location : undefined,
      field: typeof record.field === "string" ? record.field : "",
      message: record.message,
    });
  }
  return issues;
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
    const data = (await response.json()) as Partial<ErrorBody>;
    if (typeof data.message === "string" && typeof data.errorCode === "string") {
      const details =
        typeof data.details === "object" && data.details !== null ? data.details : undefined;
      return new ClientApiError({
        statusCode: typeof data.statusCode === "number" ? data.statusCode : response.status,
        errorCode: data.errorCode,
        message: data.message,
        hint:
          typeof data.hint === "string" && data.hint.trim() !== ""
            ? data.hint
            : "Kiểm tra lại thông tin và thử lại.",
        correlationId: supportReference(data, response.status, headerCorrelation),
        retryAfterSeconds: parseRetryAfterSeconds(response, details),
        fieldErrors: parseFieldIssues(details),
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

async function performFetch(
  input: string,
  init: RequestInit,
  fetchImpl: FetchLike,
): Promise<Response> {
  try {
    return await fetchImpl(input, {
      credentials: "same-origin",
      ...init,
    });
  } catch {
    throw new ClientApiError({
      statusCode: 0,
      errorCode: "NETWORK_ERROR",
      message: "Không thể kết nối tới máy chủ.",
      hint: "Kiểm tra kết nối mạng rồi thử lại.",
    });
  }
}

export async function fetchSession(
  options: { readonly forceRefresh?: boolean; readonly fetchImpl?: FetchLike } = {},
): Promise<SessionInfo> {
  const fetchImpl = options.fetchImpl ?? fetch;
  if (!options.forceRefresh && inflightSessionPromise !== null) {
    return inflightSessionPromise;
  }
  const requestPromise = (async () => {
    const response = await performFetch(
      "/api/v1/auth/session",
      {
        method: "GET",
        cache: "no-store",
        headers: { accept: "application/json" },
      },
      fetchImpl,
    );
    if (!response.ok) {
      if (response.status === 401) {
        cachedCsrfToken = null;
        clearAllOneTimeInviteLinks();
      }
      throw await parseErrorResponse(response);
    }
    const data = (await response.json()) as SessionInfo;
    cachedCsrfToken = data.csrfToken;
    return data;
  })();

  inflightSessionPromise = requestPromise;
  try {
    return await requestPromise;
  } finally {
    if (inflightSessionPromise === requestPromise) {
      inflightSessionPromise = null;
    }
  }
}

export async function ensureCsrfToken(fetchImpl: FetchLike, forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedCsrfToken !== null) {
    return cachedCsrfToken;
  }
  const session = await fetchSession({ forceRefresh: true, fetchImpl });
  return session.csrfToken;
}

function parseServerDateHeader(response: Response): string | null {
  const raw = response.headers.get("date");
  if (raw === null || raw.trim() === "") return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function jsonBody(body: unknown): string | undefined {
  return body === undefined ? undefined : JSON.stringify(body);
}

async function requestJsonWithMeta<T>(
  path: string,
  options: {
    readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    readonly body?: unknown;
    readonly signal?: AbortSignal;
    readonly fetchImpl?: FetchLike;
  } = {},
): Promise<{ readonly data: T; readonly serverDateIso: string | null }> {
  const method = options.method ?? "GET";
  const fetchImpl = options.fetchImpl ?? fetch;
  const isMutation = method !== "GET";

  const execute = async (csrfToken: string | null): Promise<Response> => {
    const headers = new Headers({ accept: "application/json" });
    // Trình duyệt tự đặt Content-Type kèm boundary khi body là FormData.
    const isForm = options.body instanceof FormData;
    if (options.body !== undefined && !isForm) {
      headers.set("content-type", "application/json");
    }
    if (csrfToken !== null) {
      headers.set("x-csrf-token", csrfToken);
    }
    return performFetch(
      path,
      {
        method,
        headers,
        cache: "no-store",
        signal: options.signal,
        body: options.body instanceof FormData ? options.body : jsonBody(options.body),
      },
      fetchImpl,
    );
  };

  let csrfToken = isMutation ? await ensureCsrfToken(fetchImpl) : null;
  let response = await execute(csrfToken);

  // Tự động làm mới mã CSRF đúng 1 lần nếu phiên vừa xoay vòng giữa chừng.
  if (isMutation && response.status === 403) {
    const firstError = await parseErrorResponse(response);
    if (firstError.errorCode === "CSRF_INVALID") {
      cachedCsrfToken = null;
      csrfToken = await ensureCsrfToken(fetchImpl, true);
      response = await execute(csrfToken);
    } else {
      throw firstError;
    }
  }

  if (!response.ok) {
    if (response.status === 401) {
      cachedCsrfToken = null;
      clearAllOneTimeInviteLinks();
    }
    throw await parseErrorResponse(response);
  }

  return {
    // 204 No Content không có thân (API-43 hủy lịch cố vấn).
    data: (response.status === 204 ? undefined : await response.json()) as T,
    serverDateIso: parseServerDateHeader(response),
  };
}

export async function requestJson<T>(
  path: string,
  options: {
    readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    readonly body?: unknown;
    readonly signal?: AbortSignal;
    readonly fetchImpl?: FetchLike;
    readonly onServerDate?: (serverDateIso: string) => void;
  } = {},
): Promise<T> {
  const { data, serverDateIso } = await requestJsonWithMeta<T>(path, options);
  if (serverDateIso !== null) {
    options.onServerDate?.(serverDateIso);
  }
  return data;
}

/** API-15: Danh sách trường thành viên ĐHĐN đang hoạt động. */
export function listUniversities(
  options: { readonly signal?: AbortSignal; readonly fetchImpl?: FetchLike } = {},
): Promise<UniversityItem[]> {
  return requestJson<UniversityItem[]>("/api/v1/universities", {
    method: "GET",
    signal: options.signal,
    fetchImpl: options.fetchImpl,
  });
}

const COMPETITIONS_PAGE_SIZE = 50;
const MAX_COMPETITION_PAGES = 20;

/**
 * API-16: Tải toàn bộ các trang cuộc thi đang mở (`PUBLISHED`) và loại các cuộc thi đã quá hạn đăng ký
 * theo giờ máy chủ (`Date` header hoặc `referenceNowIso`) để tránh tạo đội nhầm cuộc thi khi vượt 50 kết quả.
 */
export async function listOpenCompetitions(
  options: {
    readonly signal?: AbortSignal;
    readonly fetchImpl?: FetchLike;
    readonly referenceNowIso?: string;
  } = {},
): Promise<CompetitionListResponse> {
  const fetchPage = (page: number) =>
    requestJsonWithMeta<CompetitionListResponse>(
      `/api/v1/competitions?status=PUBLISHED&page=${page}&size=${COMPETITIONS_PAGE_SIZE}&sort=registrationDeadline,asc`,
      {
        method: "GET",
        signal: options.signal,
        fetchImpl: options.fetchImpl,
      },
    );

  const first = await fetchPage(1);
  const referenceNowMs =
    first.serverDateIso !== null
      ? Date.parse(first.serverDateIso)
      : options.referenceNowIso !== undefined &&
          Number.isFinite(Date.parse(options.referenceNowIso))
        ? Date.parse(options.referenceNowIso)
        : Date.now();

  const allItems: CompetitionItem[] = [...first.data.data];
  const seenIds = new Set(allItems.map((item) => item.id));
  const totalPages = Math.min(Math.max(first.data.meta.totalPages, 1), MAX_COMPETITION_PAGES);

  for (let page = 2; page <= totalPages; page += 1) {
    const next = await fetchPage(page);
    for (const item of next.data.data) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        allItems.push(item);
      }
    }
  }

  const openItems = allItems.filter(
    (item) => !isCompetitionRegistrationClosed(item.registrationDeadline, referenceNowMs),
  );

  return {
    data: openItems,
    meta: {
      page: 1,
      size: openItems.length,
      total: openItems.length,
      totalPages: openItems.length > 0 ? 1 : 0,
    },
  };
}

/** API-21: Tạo đội thi mới. */
export function createTeam(
  input: { readonly competitionId: string; readonly name: string },
  options: { readonly fetchImpl?: FetchLike } = {},
): Promise<CreateTeamResponse> {
  return requestJson<CreateTeamResponse>("/api/v1/teams", {
    method: "POST",
    body: input,
    fetchImpl: options.fetchImpl,
  });
}

/** API-68: Lập đội 2 người cùng liên hệ đã định danh trên Bảng tin. */
export function createTeamFromContact(
  input: { readonly competitionId: string; readonly name: string; readonly connectionId: string },
  options: { readonly fetchImpl?: FetchLike } = {},
): Promise<CreateTeamResponse> {
  return requestJson<CreateTeamResponse>("/api/v1/teams/from-contacts", {
    method: "POST",
    body: input,
    fetchImpl: options.fetchImpl,
  });
}

/** API-22: Xem thông tin Không gian đội thi. */
export function getTeamSpace(
  teamId: string,
  options: {
    readonly signal?: AbortSignal;
    readonly fetchImpl?: FetchLike;
    readonly onServerDate?: (serverDateIso: string) => void;
  } = {},
): Promise<TeamSpaceData> {
  return requestJson<TeamSpaceData>(`/api/v1/teams/${encodeURIComponent(teamId)}`, {
    method: "GET",
    signal: options.signal,
    fetchImpl: options.fetchImpl,
    onServerDate: options.onServerDate,
  });
}

/** API-23: Tạo lại mã mời và đường dẫn mời của đội (chỉ Trưởng nhóm). */
export function regenerateTeamInviteCode(
  teamId: string,
  options: {
    readonly fetchImpl?: FetchLike;
    readonly onServerDate?: (serverDateIso: string) => void;
  } = {},
): Promise<RegenerateInviteResponse> {
  return requestJson<RegenerateInviteResponse>(
    `/api/v1/teams/${encodeURIComponent(teamId)}/invite-code`,
    {
      method: "POST",
      fetchImpl: options.fetchImpl,
      onServerDate: options.onServerDate,
    },
  );
}

/** API-24: Gia nhập đội bằng mã mời XXX-XXX. */
export function joinTeamByCode(
  inviteCode: string,
  options: { readonly fetchImpl?: FetchLike } = {},
): Promise<JoinTeamResponse> {
  return requestJson<JoinTeamResponse>("/api/v1/teams/join", {
    method: "POST",
    body: { inviteCode },
    fetchImpl: options.fetchImpl,
  });
}

/** API-25: Gia nhập đội bằng đường dẫn mời (token 128 bit). */
export function joinTeamByLink(
  token: string,
  options: { readonly fetchImpl?: FetchLike } = {},
): Promise<JoinTeamByLinkResponse> {
  return requestJson<JoinTeamByLinkResponse>("/api/v1/teams/join-link", {
    method: "POST",
    body: { token },
    fetchImpl: options.fetchImpl,
  });
}

/** API-133: Gửi mã OTP 6 số tới email trường ĐHĐN. */
export function requestSchoolEmailOtp(
  schoolEmail: string,
  options: { readonly fetchImpl?: FetchLike; readonly forStaffRole?: boolean } = {},
): Promise<RequestSchoolEmailOtpResponse> {
  return requestJson<RequestSchoolEmailOtpResponse>("/api/v1/me/school-email/request-otp", {
    method: "POST",
    body: { schoolEmail, ...(options.forStaffRole ? { forStaffRole: true } : {}) },
    fetchImpl: options.fetchImpl,
  });
}

/** API-134: Xác nhận mã OTP 6 số email trường ĐHĐN. */
export function verifySchoolEmailOtp(
  input: { readonly schoolEmail: string; readonly code: string },
  options: { readonly fetchImpl?: FetchLike } = {},
): Promise<VerifySchoolEmailOtpResponse> {
  return requestJson<VerifySchoolEmailOtpResponse>("/api/v1/me/school-email/verify-otp", {
    method: "POST",
    body: input,
    fetchImpl: options.fetchImpl,
  });
}

/** API-03: Ghi nhận chấp thuận xử lý dữ liệu cá nhân theo mục đích hiện hành (QT12). */
export function grantDataConsents(
  purposes: readonly ConsentPurpose[],
  options: { readonly fetchImpl?: FetchLike } = {},
): Promise<ConsentsResponse> {
  return requestJson<ConsentsResponse>("/api/v1/auth/consents", {
    method: "POST",
    body: {
      purposes: [...purposes],
      termsVersion: CONSENT_POLICY_VERSION,
    },
    fetchImpl: options.fetchImpl,
  });
}

/** API-08: Khai báo Trường thành viên và Mã số sinh viên dự phòng. */
export function updateStudentIdentity(
  input: { readonly universityId: string; readonly studentCode: string },
  options: { readonly fetchImpl?: FetchLike } = {},
): Promise<UpdateStudentIdentityResponse> {
  return requestJson<UpdateStudentIdentityResponse>("/api/v1/me/student-identity", {
    method: "PUT",
    body: input,
    fetchImpl: options.fetchImpl,
  });
}
