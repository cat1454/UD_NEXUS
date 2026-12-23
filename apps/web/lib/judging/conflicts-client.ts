import { supportReference } from "@/lib/support-reference";

import type { JudgeConflict } from "./conflicts-model";

export interface JudgeConflictsResponse {
  readonly conflicts: JudgeConflict[];
  readonly teams: { readonly teamId: string; readonly name: string }[];
}
export interface JudgeConflictsErrorBody {
  readonly statusCode: number;
  readonly errorCode: string;
  readonly message: string;
  readonly hint: string;
  readonly correlationId?: string;
}
export class JudgeConflictsApiError extends Error {
  constructor(readonly body: JudgeConflictsErrorBody) {
    super(body.message);
    this.name = "JudgeConflictsApiError";
  }
}

let csrf: string | null = null;
function apiError(
  status: number,
  data: unknown,
  correlationId: string | null,
): JudgeConflictsApiError {
  const value = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  return new JudgeConflictsApiError({
    statusCode: typeof value.statusCode === "number" ? value.statusCode : status,
    errorCode: typeof value.errorCode === "string" ? value.errorCode : "INTERNAL_ERROR",
    message: typeof value.message === "string" ? value.message : "Không xử lý được yêu cầu.",
    hint: typeof value.hint === "string" ? value.hint : "Tải lại trang rồi thử lại.",
    correlationId: supportReference(data, status, correlationId),
  });
}
async function token(signal?: AbortSignal): Promise<string> {
  if (csrf) return csrf;
  const response = await fetch("/api/v1/auth/session", {
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) throw apiError(response.status, data, response.headers.get("x-correlation-id"));
  if (
    !data ||
    typeof data !== "object" ||
    !("csrfToken" in data) ||
    typeof data.csrfToken !== "string" ||
    !data.csrfToken
  ) {
    throw apiError(
      500,
      { errorCode: "INVALID_RESPONSE", message: "Không lấy được mã bảo mật phiên làm việc." },
      null,
    );
  }
  csrf = data.csrfToken;
  return csrf;
}
async function request(
  competitionId: string,
  method: "GET" | "PUT",
  conflicts?: readonly JudgeConflict[],
  signal?: AbortSignal,
): Promise<JudgeConflictsResponse> {
  const path = `/api/v1/judge/competitions/${encodeURIComponent(competitionId)}/conflicts`;
  const execute = (csrfToken?: string) =>
    fetch(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      signal,
      headers: {
        accept: "application/json",
        ...(csrfToken ? { "X-CSRF-Token": csrfToken, "content-type": "application/json" } : {}),
      },
      body: conflicts === undefined ? undefined : JSON.stringify({ conflicts }),
    });
  let response = await execute(method === "PUT" ? await token(signal) : undefined);
  let data: unknown = await response.json().catch(() => null);
  if (
    method === "PUT" &&
    response.status === 403 &&
    (data as { errorCode?: unknown } | null)?.errorCode === "CSRF_INVALID"
  ) {
    csrf = null;
    response = await execute(await token(signal));
    data = await response.json().catch(() => null);
  }
  if (!response.ok) {
    if (response.status === 401) csrf = null;
    throw apiError(response.status, data, response.headers.get("x-correlation-id"));
  }
  return data as JudgeConflictsResponse;
}
export const fetchJudgeConflicts = (competitionId: string, signal?: AbortSignal) =>
  request(competitionId, "GET", undefined, signal);
export const saveJudgeConflicts = (
  competitionId: string,
  conflicts: readonly JudgeConflict[],
  signal?: AbortSignal,
) => request(competitionId, "PUT", conflicts, signal);
