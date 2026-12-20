// API client trình duyệt cho màn hình Hồ sơ năng lực SC-06 (/me, T-050).
// Bám sát lược đồ Zod từ profile-endpoints.ts; tự nạp X-CSRF-Token và thử lại đúng 1 lần khi CSRF_INVALID.
import type { ErrorBody, ErrorCode } from "@ud-nexus/core";
import type { z } from "zod";

import type {
  achievementItemSchema,
  createPblProjectEndpoint,
  myProfileSchema,
  pblProjectSchema,
  revealedContactSchema,
  takeawayCardItemSchema,
  thinkingAxesSchema,
  thinkingAxisItemSchema,
  updateMyProfileEndpoint,
  updatePblProjectEndpoint,
} from "./profile-endpoints";

export type MyProfile = z.output<typeof myProfileSchema>;
export type AchievementItem = z.output<typeof achievementItemSchema>;
export type PblProjectItem = z.output<typeof pblProjectSchema>;
export type TakeawayCardItem = z.output<typeof takeawayCardItemSchema>;
export type ThinkingAxisItem = z.output<typeof thinkingAxisItemSchema>;
export type ThinkingAxesData = z.output<typeof thinkingAxesSchema>;
export type RevealedContactItem = z.output<typeof revealedContactSchema>;

export type UpdateMyProfileBody = z.input<typeof updateMyProfileEndpoint.body>;
export type CreatePblProjectBody = z.input<typeof createPblProjectEndpoint.body>;
export type UpdatePblProjectBody = z.input<typeof updatePblProjectEndpoint.body>;

export interface ProfileApiErrorOptions {
  readonly status: number;
  readonly errorCode: ErrorCode | "NETWORK_ERROR" | "INVALID_RESPONSE";
  readonly message: string;
  readonly hint?: string;
  readonly correlationId?: string;
}

export class ProfileApiError extends Error {
  readonly status: number;
  readonly errorCode: ErrorCode | "NETWORK_ERROR" | "INVALID_RESPONSE";
  readonly hint: string | undefined;
  readonly correlationId: string | undefined;

  constructor(options: ProfileApiErrorOptions) {
    super(options.message);
    this.name = "ProfileApiError";
    this.status = options.status;
    this.errorCode = options.errorCode;
    this.hint = options.hint;
    this.correlationId = options.correlationId;
  }
}

let cachedCsrfToken: string | null = null;

export function clearProfileCsrfCache(): void {
  cachedCsrfToken = null;
}

async function parseErrorResponse(response: Response): Promise<ProfileApiError> {
  let body: Partial<ErrorBody> | null = null;
  try {
    body = (await response.json()) as Partial<ErrorBody>;
  } catch {
    body = null;
  }
  const errorCode: ErrorCode =
    typeof body?.errorCode === "string"
      ? body.errorCode
      : response.status === 401
        ? "UNAUTHENTICATED"
        : response.status === 403
          ? "FORBIDDEN"
          : "INTERNAL_ERROR";
  const message =
    typeof body?.message === "string" && body.message.trim() !== ""
      ? body.message
      : `Yêu cầu thất bại (mã ${response.status}).`;
  const hint = typeof body?.hint === "string" && body.hint.trim() !== "" ? body.hint : undefined;
  const correlationId =
    typeof body?.correlationId === "string" && body.correlationId.trim() !== ""
      ? body.correlationId
      : undefined;

  return new ProfileApiError({
    status: response.status,
    errorCode,
    message,
    hint,
    correlationId,
  });
}

async function performFetch(input: RequestInfo | URL, init: RequestInit): Promise<Response> {
  try {
    return await fetch(input, { credentials: "same-origin", ...init });
  } catch {
    throw new ProfileApiError({
      status: 0,
      errorCode: "NETWORK_ERROR",
      message: "Không thể kết nối tới máy chủ.",
      hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
    });
  }
}

async function ensureCsrfToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedCsrfToken !== null) {
    return cachedCsrfToken;
  }
  const response = await performFetch("/api/v1/auth/session", {
    method: "GET",
    headers: { accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) {
    if (response.status === 401) {
      cachedCsrfToken = null;
    }
    throw await parseErrorResponse(response);
  }
  const data = (await response.json()) as { csrfToken?: unknown };
  if (typeof data.csrfToken !== "string" || data.csrfToken.trim() === "") {
    throw new ProfileApiError({
      status: 500,
      errorCode: "INVALID_RESPONSE",
      message: "Không lấy được mã bảo mật phiên làm việc.",
      hint: "Tải lại trang hoặc đăng nhập lại.",
    });
  }
  cachedCsrfToken = data.csrfToken;
  return cachedCsrfToken;
}

async function requestJson<T>(
  path: string,
  options: {
    readonly method?: "GET" | "POST" | "PATCH" | "DELETE";
    readonly body?: unknown;
    readonly signal?: AbortSignal;
    readonly expectNoContent?: boolean;
  } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const isMutation = method !== "GET";

  const execute = async (csrfToken: string | null): Promise<Response> => {
    const headers = new Headers({ accept: "application/json" });
    if (options.body !== undefined) {
      headers.set("content-type", "application/json");
    }
    if (csrfToken !== null) {
      headers.set("x-csrf-token", csrfToken);
    }
    return performFetch(path, {
      method,
      headers,
      cache: "no-store",
      signal: options.signal,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  };

  let csrfToken = isMutation ? await ensureCsrfToken() : null;
  let response = await execute(csrfToken);

  if (isMutation && response.status === 403) {
    const firstError = await parseErrorResponse(response);
    if (firstError.errorCode === "CSRF_INVALID") {
      cachedCsrfToken = null;
      csrfToken = await ensureCsrfToken(true);
      response = await execute(csrfToken);
    } else {
      throw firstError;
    }
  }

  if (!response.ok) {
    if (response.status === 401) {
      cachedCsrfToken = null;
    }
    throw await parseErrorResponse(response);
  }

  if (options.expectNoContent || response.status === 204) {
    return undefined as T;
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ProfileApiError({
      status: response.status,
      errorCode: "INVALID_RESPONSE",
      message: "Phản hồi từ máy chủ không đúng định dạng.",
      hint: "Thử tải lại trang.",
    });
  }
}

export function fetchMyProfile(signal?: AbortSignal): Promise<MyProfile> {
  return requestJson<MyProfile>("/api/v1/me", { method: "GET", signal });
}

export function updateMyProfile(body: UpdateMyProfileBody): Promise<MyProfile> {
  return requestJson<MyProfile>("/api/v1/me/profile", {
    method: "PATCH",
    body,
  });
}

export function createPblProject(body: CreatePblProjectBody): Promise<PblProjectItem> {
  return requestJson<PblProjectItem>("/api/v1/me/pbl-projects", {
    method: "POST",
    body,
  });
}

export function updatePblProject(
  projectId: string,
  body: UpdatePblProjectBody,
): Promise<PblProjectItem> {
  return requestJson<PblProjectItem>(`/api/v1/me/pbl-projects/${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    body,
  });
}

export function deletePblProject(projectId: string): Promise<void> {
  return requestJson<void>(`/api/v1/me/pbl-projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
    expectNoContent: true,
  });
}

export function updateTakeawayCardVisibility(
  cardId: string,
  isPublic: boolean,
): Promise<TakeawayCardItem> {
  return requestJson<TakeawayCardItem>(`/api/v1/me/takeaway-cards/${encodeURIComponent(cardId)}`, {
    method: "PATCH",
    body: { isPublic },
  });
}
