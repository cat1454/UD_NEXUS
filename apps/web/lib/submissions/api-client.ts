// Client gọi nhóm API soạn & nộp bài (API-22, API-28, API-167, API-29..API-35, API-37, API-38) phía trình duyệt (T-074, T-089).
// Tự động gắn X-CSRF-Token (thử lại 1 lần khi CSRF_INVALID), giữ nguyên mã lỗi chuẩn của backend,
// đọc Retry-After/retryAfterSeconds cho 429 và hỗ trợ Idempotency-Key cho API-35.
import type {
  DraftWritableSource,
  SubmissionFileScanStatus,
  SubmissionLinkCheckStatus,
  SubmissionStatus,
  SubmissionVersionSource,
  TeamEligibilityReason,
  TeamEligibilityStatus,
  TeamMemberRole,
  TeamSource,
  TeamStatus,
  VerificationStatus,
} from "@ud-nexus/core";

export interface TeamSpaceContextResponse {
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
  } | null;
  readonly members: readonly {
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
  }[];
}

export interface SubmissionLinkItem {
  readonly id: string;
  readonly fieldKey: string;
  readonly url: string;
  readonly host: string;
  readonly checkStatus: SubmissionLinkCheckStatus;
  readonly failureReason: string | null;
  readonly checkedAt: string | null;
}

export interface SubmissionFileItem {
  readonly id: string;
  readonly originalName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly scanStatus: SubmissionFileScanStatus;
  readonly uploadedById: string;
  readonly createdAt: string;
}

export interface ActiveFieldLockItem {
  readonly fieldKey: string;
  readonly lockedByUserId: string;
  readonly lockedBy: string;
  readonly expiresAt: string;
}

export interface SubmissionDetailResponse {
  readonly submissionId: string;
  readonly status: SubmissionStatus;
  readonly fields: Record<string, string>;
  readonly links: readonly SubmissionLinkItem[];
  readonly files: readonly SubmissionFileItem[];
  readonly currentVersion: number;
  readonly submittedVersion: number | null;
  readonly submittedAt: string | null;
  readonly deadlineAt: string;
  readonly linkFixDeadline: string | null;
  readonly fieldLocks: readonly ActiveFieldLockItem[];
}

export interface SaveDraftPayload {
  readonly baseVersion: number;
  readonly fields: Record<string, string>;
  readonly links?: readonly {
    readonly id?: string;
    readonly fieldKey: string;
    readonly url: string;
  }[];
  readonly source?: DraftWritableSource;
}

export interface SaveDraftResponse {
  readonly version: number;
}

export interface AcquireFieldLockResponse {
  readonly fieldKey: string;
  readonly expiresAt: string;
}

export interface SubmissionVersionItem {
  readonly version: number;
  readonly createdBy: {
    readonly id: string;
    readonly fullName: string;
  };
  readonly createdAt: string;
  readonly source: SubmissionVersionSource;
}

export interface SubmissionVersionsResponse {
  readonly data: readonly SubmissionVersionItem[];
  readonly meta: {
    readonly page: number;
    readonly size: number;
    readonly total: number;
    readonly totalPages: number;
  };
}

export interface RestoreSubmissionVersionResponse {
  readonly version: number;
  readonly restoredFromVersion: number;
  readonly status: SubmissionStatus;
  readonly fields: Record<string, string>;
  readonly links: readonly SubmissionLinkItem[];
}

export type KnownPreflightCheckKey =
  "TEAM_SIZE" | "INTER_SCHOOL" | "FILE_FORMAT" | "LINK_PUBLIC" | "MEMBER_VERIFIED";

export type PreflightCheckSeverity = "BLOCKING" | "WARNING";

export interface PreflightCheckItem {
  readonly key: string;
  readonly ok: boolean;
  readonly severity: PreflightCheckSeverity;
  readonly message: string;
  readonly hint?: string | null;
}

export interface PreflightLinkStatusItem {
  readonly id: string;
  readonly checkStatus: SubmissionLinkCheckStatus;
  readonly failureReason?: string | null;
  readonly hint?: string | null;
}

export interface SubmissionPreflightResponse {
  readonly passed: boolean;
  readonly checkedVersion: number;
  readonly checks: readonly PreflightCheckItem[];
  readonly links?: readonly PreflightLinkStatusItem[];
}

export interface SubmitSubmissionResponse {
  readonly status: SubmissionStatus;
  readonly submittedVersion: number;
  readonly submittedAt: string;
}

export interface UploadSubmissionFileResponse {
  readonly fileId: string;
  readonly scanStatus: "PENDING";
}

export interface SubmissionApiErrorPayload {
  readonly statusCode: number;
  readonly errorCode: string;
  readonly message: string;
  readonly hint: string;
  readonly details?: Record<string, unknown>;
  readonly correlationId?: string;
}

export interface FieldLockErrorDetails {
  readonly fieldKey: string;
  readonly lockedBy: string;
  readonly lockedByUserId: string;
  readonly expiresAt: string;
}

export interface VersionConflictErrorDetails {
  readonly currentVersion: number;
  readonly recoveryVersion: number;
}

export class SubmissionApiClientError extends Error {
  readonly statusCode: number;
  readonly errorCode: string;
  readonly hint: string;
  readonly details?: Record<string, unknown>;
  readonly correlationId?: string;
  readonly retryAfterSeconds?: number;
  readonly isNetworkError: boolean;

  constructor(
    payload: SubmissionApiErrorPayload,
    options?: {
      readonly retryAfterSeconds?: number;
      readonly isNetworkError?: boolean;
    },
  ) {
    super(payload.message);
    this.name = "SubmissionApiClientError";
    this.statusCode = payload.statusCode;
    this.errorCode = payload.errorCode;
    this.hint = payload.hint;
    this.details = payload.details;
    this.correlationId = payload.correlationId;
    this.retryAfterSeconds = options?.retryAfterSeconds;
    this.isNetworkError = options?.isNetworkError ?? false;
  }
}

export function isSubmissionApiClientError(value: unknown): value is SubmissionApiClientError {
  return value instanceof SubmissionApiClientError;
}

export function extractFieldLockErrorDetails(
  error: SubmissionApiClientError,
): FieldLockErrorDetails | null {
  if (error.errorCode !== "FIELD_LOCKED" || !error.details) return null;
  const { fieldKey, lockedBy, lockedByUserId, expiresAt } = error.details;
  if (
    typeof fieldKey === "string" &&
    typeof lockedBy === "string" &&
    typeof lockedByUserId === "string" &&
    typeof expiresAt === "string"
  ) {
    return { fieldKey, lockedBy, lockedByUserId, expiresAt };
  }
  return null;
}

export function extractVersionConflictDetails(
  error: SubmissionApiClientError,
): VersionConflictErrorDetails | null {
  if (error.errorCode !== "VERSION_CONFLICT" || !error.details) return null;
  const { currentVersion, recoveryVersion } = error.details;
  if (typeof currentVersion === "number" && typeof recoveryVersion === "number") {
    return { currentVersion, recoveryVersion };
  }
  return null;
}

export function extractRetryAfterSeconds(error: SubmissionApiClientError, fallback = 10): number {
  const fromDetails = error.details?.retryAfterSeconds;
  if (typeof fromDetails === "number" && Number.isFinite(fromDetails) && fromDetails > 0) {
    return Math.ceil(fromDetails);
  }
  if (
    typeof error.retryAfterSeconds === "number" &&
    Number.isFinite(error.retryAfterSeconds) &&
    error.retryAfterSeconds > 0
  ) {
    return Math.ceil(error.retryAfterSeconds);
  }
  return fallback;
}

export function extractPreflightFailureChecks(
  error: SubmissionApiClientError,
): readonly PreflightCheckItem[] | null {
  const raw = error.details?.checks;
  if (!Array.isArray(raw)) return null;
  const parsed: PreflightCheckItem[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    if (
      typeof record.key === "string" &&
      typeof record.ok === "boolean" &&
      (record.severity === "BLOCKING" || record.severity === "WARNING") &&
      typeof record.message === "string"
    ) {
      parsed.push({
        key: record.key,
        ok: record.ok,
        severity: record.severity,
        message: record.message,
        hint: typeof record.hint === "string" ? record.hint : null,
      });
    }
  }
  return parsed.length > 0 ? parsed : null;
}

export function extractPreflightFailureLinks(
  error: SubmissionApiClientError,
): readonly PreflightLinkStatusItem[] | null {
  const raw = error.details?.links;
  if (!Array.isArray(raw)) return null;
  const parsed: PreflightLinkStatusItem[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id === "string" && typeof record.checkStatus === "string") {
      parsed.push({
        id: record.id,
        checkStatus: record.checkStatus as SubmissionLinkCheckStatus,
        failureReason: typeof record.failureReason === "string" ? record.failureReason : null,
        hint: typeof record.hint === "string" ? record.hint : null,
      });
    }
  }
  return parsed.length > 0 ? parsed : null;
}

let cachedCsrfToken: string | null = null;

export function clearSubmissionClientCsrfCache(): void {
  cachedCsrfToken = null;
}

async function fetchCsrfToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedCsrfToken !== null) {
    return cachedCsrfToken;
  }

  let response: Response;
  try {
    response = await fetch("/api/v1/auth/session", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
  } catch {
    throw new SubmissionApiClientError(
      {
        statusCode: 0,
        errorCode: "NETWORK_ERROR",
        message: "Không thể kết nối tới máy chủ để kiểm tra phiên đăng nhập.",
        hint: "Kiểm tra kết nối mạng rồi thử lại. Bản nháp vẫn được giữ cục bộ.",
      },
      { isNetworkError: true },
    );
  }

  if (response.status === 401) {
    cachedCsrfToken = null;
    throw new SubmissionApiClientError({
      statusCode: 401,
      errorCode: "UNAUTHENTICATED",
      message: "Phiên đăng nhập đã hết hạn.",
      hint: "Đăng nhập lại để tiếp tục; nội dung chưa lưu vẫn được giữ trên trình duyệt.",
    });
  }

  const parsed = await safeParseJson(response);
  const csrfToken =
    typeof parsed === "object" &&
    parsed !== null &&
    "csrfToken" in parsed &&
    typeof (parsed as { csrfToken?: unknown }).csrfToken === "string"
      ? (parsed as { csrfToken: string }).csrfToken
      : null;

  if (!response.ok || csrfToken === null || csrfToken.trim() === "") {
    throw await buildErrorFromResponse(response, parsed);
  }

  cachedCsrfToken = csrfToken;
  return csrfToken;
}

async function safeParseJson(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function parseRetryAfterHeader(response: Response): number | undefined {
  const header = response.headers.get("retry-after");
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
  return undefined;
}

async function buildErrorFromResponse(
  response: Response,
  preParsedBody?: unknown,
): Promise<SubmissionApiClientError> {
  const parsed = preParsedBody !== undefined ? preParsedBody : await safeParseJson(response);
  const retryAfterSeconds = parseRetryAfterHeader(response);

  if (response.status === 413) {
    const bodyRecord =
      typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
    return new SubmissionApiClientError({
      statusCode: 413,
      errorCode:
        typeof bodyRecord?.errorCode === "string" ? bodyRecord.errorCode : "PAYLOAD_TOO_LARGE",
      message:
        typeof bodyRecord?.message === "string"
          ? bodyRecord.message
          : "Dung lượng bản nháp vượt quá giới hạn cho phép của máy chủ.",
      hint:
        typeof bodyRecord?.hint === "string"
          ? bodyRecord.hint
          : "Rút gọn bớt nội dung văn bản rồi thử lưu lại. Bản nháp cục bộ vẫn được giữ nguyên.",
      correlationId:
        typeof bodyRecord?.correlationId === "string"
          ? bodyRecord.correlationId
          : (response.headers.get("x-correlation-id") ?? undefined),
    });
  }

  if (typeof parsed === "object" && parsed !== null) {
    const record = parsed as Record<string, unknown>;
    if (typeof record.errorCode === "string" && typeof record.message === "string") {
      return new SubmissionApiClientError(
        {
          statusCode: typeof record.statusCode === "number" ? record.statusCode : response.status,
          errorCode: record.errorCode,
          message: record.message,
          hint: typeof record.hint === "string" ? record.hint : "Vui lòng thử lại sau.",
          details:
            typeof record.details === "object" && record.details !== null
              ? (record.details as Record<string, unknown>)
              : undefined,
          correlationId:
            typeof record.correlationId === "string"
              ? record.correlationId
              : (response.headers.get("x-correlation-id") ?? undefined),
        },
        { retryAfterSeconds },
      );
    }
  }

  if (response.status === 404) {
    return new SubmissionApiClientError({
      statusCode: 404,
      errorCode: "NOT_FOUND",
      message: "Không tìm thấy hồ sơ dự thi hoặc bạn không còn quyền truy cập.",
      hint: "Kiểm tra lại trạng thái đội thi hoặc tải lại trang.",
      correlationId: response.headers.get("x-correlation-id") ?? undefined,
    });
  }

  return new SubmissionApiClientError(
    {
      statusCode: response.status,
      errorCode: response.status === 401 ? "UNAUTHENTICATED" : "INTERNAL_ERROR",
      message:
        response.status === 401
          ? "Phiên đăng nhập đã hết hạn."
          : "Máy chủ tạm thời không xử lý được yêu cầu.",
      hint:
        response.status === 401
          ? "Đăng nhập lại để tiếp tục."
          : "Thử lại sau ít phút. Bản nháp của bạn vẫn được giữ an toàn.",
      correlationId: response.headers.get("x-correlation-id") ?? undefined,
    },
    { retryAfterSeconds },
  );
}

interface RequestOptions {
  readonly method: "GET" | "POST" | "PATCH" | "DELETE";
  readonly path: string;
  readonly body?: unknown;
  readonly csrf?: boolean;
  readonly idempotencyKey?: string;
  readonly submissionVersion?: number;
  readonly keepalive?: boolean;
  readonly signal?: AbortSignal;
}

async function requestJson<T>(options: RequestOptions, retriedCsrf = false): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (options.idempotencyKey !== undefined) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  if (options.submissionVersion !== undefined) {
    headers["X-Submission-Version"] = String(options.submissionVersion);
  }

  if (options.csrf) {
    headers["X-CSRF-Token"] = await fetchCsrfToken(retriedCsrf);
  }

  let response: Response;
  try {
    response = await fetch(options.path, {
      method: options.method,
      credentials: "same-origin",
      cache: "no-store",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      keepalive: options.keepalive,
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new SubmissionApiClientError(
      {
        statusCode: 0,
        errorCode: "NETWORK_ERROR",
        message: "Mất kết nối mạng hoặc không thể gửi yêu cầu tới máy chủ.",
        hint: "Kiểm tra lại kết nối mạng; nội dung chưa lưu vẫn được giữ cục bộ trên trình duyệt.",
      },
      { isNetworkError: true },
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const parsed = await safeParseJson(response);

  if (!response.ok) {
    const apiError = await buildErrorFromResponse(response, parsed);
    if (options.csrf && !retriedCsrf && apiError.errorCode === "CSRF_INVALID") {
      cachedCsrfToken = null;
      return requestJson<T>(options, true);
    }
    if (apiError.errorCode === "UNAUTHENTICATED") {
      cachedCsrfToken = null;
    }
    throw apiError;
  }

  return parsed as T;
}

export function fetchTeamSpaceContext(
  teamId: string,
  signal?: AbortSignal,
): Promise<TeamSpaceContextResponse> {
  return requestJson<TeamSpaceContextResponse>({
    method: "GET",
    path: `/api/v1/teams/${encodeURIComponent(teamId)}`,
    signal,
  });
}

export function openRoundSubmission(
  teamId: string,
  roundId: string,
  signal?: AbortSignal,
): Promise<SubmissionDetailResponse> {
  return requestJson<SubmissionDetailResponse>({
    method: "GET",
    path: `/api/v1/teams/${encodeURIComponent(teamId)}/rounds/${encodeURIComponent(roundId)}/submission`,
    signal,
  });
}

export function initRoundSubmission(
  teamId: string,
  roundId: string,
): Promise<SubmissionDetailResponse> {
  return requestJson<SubmissionDetailResponse>({
    method: "POST",
    path: `/api/v1/teams/${encodeURIComponent(teamId)}/rounds/${encodeURIComponent(roundId)}/submission`,
    csrf: true,
  });
}

export function saveSubmissionDraft(
  submissionId: string,
  payload: SaveDraftPayload,
): Promise<SaveDraftResponse> {
  return requestJson<SaveDraftResponse>({
    method: "PATCH",
    path: `/api/v1/submissions/${encodeURIComponent(submissionId)}/draft`,
    body: payload,
    csrf: true,
  });
}

export function acquireSubmissionFieldLock(
  submissionId: string,
  fieldKey: string,
  options?: { readonly editorId?: string },
): Promise<AcquireFieldLockResponse> {
  return requestJson<AcquireFieldLockResponse>({
    method: "POST",
    path: `/api/v1/submissions/${encodeURIComponent(submissionId)}/field-locks`,
    body: options?.editorId ? { fieldKey, editorId: options.editorId } : { fieldKey },
    csrf: true,
  });
}

export function releaseSubmissionFieldLock(
  submissionId: string,
  fieldKey: string,
  options?: { readonly keepalive?: boolean; readonly editorId?: string },
): Promise<void> {
  const query = options?.editorId
    ? `?${new URLSearchParams({ editorId: options.editorId }).toString()}`
    : "";
  return requestJson<void>({
    method: "DELETE",
    path: `/api/v1/submissions/${encodeURIComponent(submissionId)}/field-locks/${encodeURIComponent(fieldKey)}${query}`,
    csrf: true,
    keepalive: options?.keepalive,
  });
}

export function fetchSubmissionVersions(
  submissionId: string,
  page = 1,
  size = 15,
): Promise<SubmissionVersionsResponse> {
  const query = new URLSearchParams({
    page: String(page),
    size: String(size),
  });
  return requestJson<SubmissionVersionsResponse>({
    method: "GET",
    path: `/api/v1/submissions/${encodeURIComponent(submissionId)}/versions?${query.toString()}`,
  });
}

export function restoreSubmissionVersion(
  submissionId: string,
  version: number,
): Promise<RestoreSubmissionVersionResponse> {
  return requestJson<RestoreSubmissionVersionResponse>({
    method: "POST",
    path: `/api/v1/submissions/${encodeURIComponent(submissionId)}/versions/${encodeURIComponent(String(version))}/restore`,
    csrf: true,
  });
}

/** API-34: Chạy danh sách kiểm tra tiền nộp (thuộc T-058). */
export function runSubmissionPreflight(submissionId: string): Promise<SubmissionPreflightResponse> {
  return requestJson<SubmissionPreflightResponse>({
    method: "POST",
    path: `/api/v1/submissions/${encodeURIComponent(submissionId)}/preflight`,
    csrf: true,
  });
}

/** API-35: Nộp bài chính thức (chỉ Trưởng nhóm, kèm Idempotency-Key & X-Submission-Version; thuộc PR #288 / T-058). */
export function submitSubmissionOfficial(
  submissionId: string,
  options: {
    readonly idempotencyKey: string;
    readonly submissionVersion: number;
  },
): Promise<SubmitSubmissionResponse> {
  return requestJson<SubmitSubmissionResponse>({
    method: "POST",
    path: `/api/v1/submissions/${encodeURIComponent(submissionId)}/submit`,
    csrf: true,
    idempotencyKey: options.idempotencyKey,
    submissionVersion: options.submissionVersion,
  });
}

/**
 * API-37: Tải một tệp dự thi lên qua multipart/form-data (T-083, T-089).
 * Trình duyệt tự đặt Content-Type và boundary khi body là FormData.
 */
export async function uploadSubmissionFile(
  submissionId: string,
  file: File,
  options?: { readonly signal?: AbortSignal },
  retriedCsrf = false,
): Promise<UploadSubmissionFileResponse> {
  const csrfToken = await fetchCsrfToken(retriedCsrf);
  const formData = new FormData();
  formData.append("file", file);

  let response: Response;
  try {
    response = await fetch(`/api/v1/submissions/${encodeURIComponent(submissionId)}/files`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "X-CSRF-Token": csrfToken,
      },
      body: formData,
      signal: options?.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new SubmissionApiClientError(
      {
        statusCode: 0,
        errorCode: "NETWORK_ERROR",
        message: "Mất kết nối mạng hoặc không thể tải tệp lên máy chủ.",
        hint: "Kiểm tra kết nối mạng rồi thử tải lại tệp. Nội dung bản nháp không bị ảnh hưởng.",
      },
      { isNetworkError: true },
    );
  }

  const parsed = await safeParseJson(response);
  if (!response.ok) {
    const apiError = await buildErrorFromResponse(response, parsed);
    if (!retriedCsrf && apiError.errorCode === "CSRF_INVALID") {
      cachedCsrfToken = null;
      return uploadSubmissionFile(submissionId, file, options, true);
    }
    if (apiError.errorCode === "UNAUTHENTICATED") {
      cachedCsrfToken = null;
    }
    throw apiError;
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as { fileId?: unknown }).fileId !== "string" ||
    (parsed as { scanStatus?: unknown }).scanStatus !== "PENDING"
  ) {
    throw new SubmissionApiClientError({
      statusCode: response.status,
      errorCode: "INTERNAL_ERROR",
      message: "Phản hồi tải tệp từ máy chủ không đúng định dạng.",
      hint: "Bấm cập nhật trạng thái tệp để kiểm tra danh sách hiện tại.",
    });
  }

  return parsed as UploadSubmissionFileResponse;
}

function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const utf8Match = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (utf8Match?.[1]) {
    try {
      const decoded = decodeURIComponent(utf8Match[1].trim());
      return decoded.split(/[\\/]/).at(-1)?.trim() || null;
    } catch {
      return null;
    }
  }
  const quotedMatch = /filename\s*=\s*"([^"]+)"/i.exec(header);
  if (quotedMatch?.[1]) {
    return quotedMatch[1].split(/[\\/]/).at(-1)?.trim() || null;
  }
  return null;
}

/**
 * API-38 GET: Tải xuống tệp dự thi đã quét sạch (CLEAN).
 * Không dùng URL storage nội bộ; luôn đi qua route được backend kiểm quyền và trả attachment.
 */
export async function downloadSubmissionFile(
  submissionId: string,
  fileId: string,
  fallbackFileName: string,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(
      `/api/v1/submissions/${encodeURIComponent(submissionId)}/files/${encodeURIComponent(fileId)}`,
      {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      },
    );
  } catch {
    throw new SubmissionApiClientError(
      {
        statusCode: 0,
        errorCode: "NETWORK_ERROR",
        message: "Mất kết nối mạng khi tải tệp xuống.",
        hint: "Kiểm tra kết nối mạng rồi thử tải lại tệp.",
      },
      { isNetworkError: true },
    );
  }

  if (!response.ok) {
    const apiError = await buildErrorFromResponse(response);
    if (apiError.errorCode === "UNAUTHENTICATED") {
      cachedCsrfToken = null;
    }
    throw apiError;
  }

  const blob = await response.blob();
  const safeName =
    parseContentDispositionFilename(response.headers.get("content-disposition")) ??
    (fallbackFileName.split(/[\\/]/).at(-1)?.trim() || "tai-lieu");

  if (typeof window !== "undefined" && typeof URL.createObjectURL === "function") {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = safeName;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }
  }
}

/**
 * API-38 DELETE: Xóa tệp dự thi chưa thuộc manifest chính thức (OFFICIAL/LINK_FIX).
 * Backend trả 409 RESOURCE_IN_USE nếu tệp đã được chốt trong bất kỳ manifest chính thức nào.
 */
export function deleteSubmissionFile(submissionId: string, fileId: string): Promise<void> {
  return requestJson<void>({
    method: "DELETE",
    path: `/api/v1/submissions/${encodeURIComponent(submissionId)}/files/${encodeURIComponent(fileId)}`,
    csrf: true,
  });
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Dự phòng sinh UUIDv4 chuẩn RFC 4122 khi môi trường thiếu crypto.randomUUID (khớp z.uuid() của API-35).
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
