export interface JudgeAssignmentDetail {
  readonly assignmentId: string;
  readonly assignmentStatus: "ASSIGNED" | "IN_PROGRESS" | "LOCKED";
  readonly competitionId: string;
  readonly round: {
    readonly roundId: string;
    readonly name: string;
    readonly status: "JUDGING" | "DONE";
    readonly judgingDeadlineAt: string | null;
  };
  readonly submission: {
    readonly submissionId: string;
    readonly submittedVersionNo: number;
    readonly submittedAt: string;
    readonly fields: Record<string, string>;
    readonly links: readonly {
      readonly linkId: string;
      readonly fieldKey: string;
      readonly url: string;
      readonly checkStatus: "PUBLIC_OK" | "PRIVATE" | "BLOCKED_DOMAIN" | "UNREACHABLE";
      readonly failureReason: string | null;
    }[];
    readonly files: readonly {
      readonly fileId: string;
      readonly originalName: string;
      readonly mimeType: string;
      readonly sizeBytes: number;
      readonly scanStatus: "CLEAN";
    }[];
  };
  readonly rubric: readonly {
    readonly criterionId: string;
    readonly name: string;
    readonly description: string | null;
    readonly tieBreakPriority: number;
  }[];
  readonly score: {
    readonly scoreId: string;
    readonly status: "DRAFT" | "UNLOCKED" | "LOCKED";
    readonly items: readonly {
      readonly criterionId: string;
      readonly value: number;
      readonly comment: string | null;
    }[];
    readonly overallComment: string | null;
    readonly average: number | null;
    readonly lockedAt: string | null;
  } | null;
}

export interface JudgeScoreApiErrorBody {
  readonly statusCode: number;
  readonly errorCode: string;
  readonly message: string;
  readonly hint: string;
  readonly correlationId?: string;
  readonly details?: { readonly reason?: string };
}

export class JudgeScoreApiError extends Error {
  constructor(readonly body: JudgeScoreApiErrorBody) {
    super(body.message);
    this.name = "JudgeScoreApiError";
  }
}

let cachedCsrfToken: string | null = null;

async function csrfToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedCsrfToken !== null) return cachedCsrfToken;
  const response = await fetch("/api/v1/auth/session", {
    credentials: "same-origin",
    cache: "no-store",
    headers: { accept: "application/json" },
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok || typeof data !== "object" || data === null || !("csrfToken" in data)) {
    throw errorFromBody(response.status, data, response.headers.get("x-correlation-id"));
  }
  const token = data.csrfToken;
  if (typeof token !== "string" || token.trim() === "") {
    throw new JudgeScoreApiError({
      statusCode: 500,
      errorCode: "INVALID_RESPONSE",
      message: "Không lấy được mã bảo mật phiên làm việc.",
      hint: "Tải lại trang hoặc đăng nhập lại.",
    });
  }
  cachedCsrfToken = token;
  return token;
}

function errorFromBody(status: number, value: unknown, headerCorrelationId: string | null) {
  const body = typeof value === "object" && value !== null ? value : {};
  const data = body as Record<string, unknown>;
  return new JudgeScoreApiError({
    statusCode: typeof data.statusCode === "number" ? data.statusCode : status,
    errorCode: typeof data.errorCode === "string" ? data.errorCode : "INTERNAL_ERROR",
    message:
      typeof data.message === "string"
        ? data.message
        : "Máy chủ tạm thời không xử lý được yêu cầu.",
    hint: typeof data.hint === "string" ? data.hint : "Tải lại trang rồi thử lại.",
    correlationId:
      typeof data.correlationId === "string"
        ? data.correlationId
        : (headerCorrelationId ?? undefined),
    details:
      data.details &&
      typeof data.details === "object" &&
      typeof (data.details as Record<string, unknown>).reason === "string"
        ? { reason: (data.details as { reason: string }).reason }
        : undefined,
  });
}

export async function requestJson<T>(
  path: string,
  method: "GET" | "PUT" | "POST",
  body?: unknown,
  revision?: string,
  signal?: AbortSignal,
): Promise<T> {
  const execute = async (token: string | null) => {
    const headers = new Headers({ accept: "application/json" });
    if (body !== undefined) headers.set("content-type", "application/json");
    if (revision) headers.set("X-Score-Revision", revision);
    if (token !== null) headers.set("x-csrf-token", token);
    return fetch(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers,
      signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };

  const mutating = method !== "GET";
  let token = mutating ? await csrfToken() : null;
  let response = await execute(token);
  let data: unknown = await response.json().catch(() => null);
  if (
    mutating &&
    response.status === 403 &&
    (data as { errorCode?: unknown } | null)?.errorCode === "CSRF_INVALID"
  ) {
    cachedCsrfToken = null;
    token = await csrfToken(true);
    response = await execute(token);
    data = await response.json().catch(() => null);
  }
  if (!response.ok) {
    if (response.status === 401) cachedCsrfToken = null;
    throw errorFromBody(response.status, data, response.headers.get("x-correlation-id"));
  }
  return data as T;
}

import type { JudgeAssignmentListResponse } from "./assignments-model";

export function fetchJudgeAssignments(
  queryString: string,
  signal?: AbortSignal,
): Promise<JudgeAssignmentListResponse> {
  const path = queryString
    ? `/api/v1/judge/assignments?${queryString}`
    : "/api/v1/judge/assignments";
  return requestJson(path, "GET", undefined, undefined, signal);
}

export function fetchJudgeAssignment(assignmentId: string): Promise<JudgeAssignmentDetail> {
  return requestJson(`/api/v1/judge/assignments/${assignmentId}`, "GET");
}

export function saveJudgeScoreDraft(
  assignmentId: string,
  body: {
    readonly items: readonly {
      readonly criterionId: string;
      readonly value: number;
      readonly comment: string | null;
    }[];
    readonly overallComment: string | null;
  },
): Promise<{ revision: string }> {
  return requestJson(`/api/v1/judge/assignments/${assignmentId}/score`, "PUT", body);
}

export function lockJudgeScore(assignmentId: string, revision: string): Promise<unknown> {
  if (!revision) throw new Error("Missing score revision");
  return requestJson(
    `/api/v1/judge/assignments/${assignmentId}/score/lock`,
    "POST",
    undefined,
    revision,
  );
}
