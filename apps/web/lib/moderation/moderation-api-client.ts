import { supportReference } from "@/lib/support-reference";

export type ReportTargetType =
  "FEED_POST" | "FEED_COMMENT" | "DROP_MESSAGE" | "SAVED_CONNECTION_MESSAGE";
export type ReportReason =
  "SPAM" | "HARASSMENT" | "PERSONAL_INFO" | "IDEA_THEFT" | "INAPPROPRIATE" | "OTHER";
export type ReportResult = { id: string; status: "OPEN" | "AUTO_HIDDEN" };
export type BlockContextType = "FEED_POST" | "DROP_ROOM" | "FEED_CONNECTION" | "SAVED_CONNECTION";
export type AliasBlock = {
  blockId: string;
  contextType: BlockContextType;
  contextId: string;
  alias: string;
  createdAt: string;
};
export type PageResult<T> = {
  data: T[];
  meta: { page: number; size: number; total: number; totalPages: number };
};
export type Sanction = {
  sanctionId: string;
  level: "WARNING" | "ANON_RESTRICT_7D" | "ACCOUNT_LOCK";
  reason: string;
  startsAt: string;
  endsAt: string | null;
  appealStatus: "PENDING" | "ACCEPTED" | "REJECTED" | null;
};
export type SessionInfo = {
  csrfToken: string;
  roles: { system: "STUDENT" | "STAFF" | "ADMIN" };
  accountStatus: "ACTIVE" | "SUSPENDED";
  sessionScope: "FULL" | "SUSPENDED_APPEAL_ONLY";
};

export class ModerationApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message = moderationErrorMessage(code),
    public readonly hint?: string,
    public readonly correlationId?: string,
  ) {
    super(message);
  }
}
export function moderationErrorMessage(code: string): string {
  const messages: Record<string, string> = {
    REPORT_DUPLICATE: "Bạn đã báo cáo nội dung này.",
    RATE_LIMITED: "Bạn đã gửi quá nhiều báo cáo. Vui lòng thử lại sau.",
    APPEAL_ALREADY_SUBMITTED: "Bạn đã gửi khiếu nại cho quyết định này.",
    CONFLICT: "Thao tác không thể hoàn tất do dữ liệu đã thay đổi.",
    ANON_RESTRICTED: "Tài khoản đang bị hạn chế chức năng này.",
    ACCOUNT_SUSPENDED: "Tài khoản đang bị đình chỉ.",
    FORBIDDEN: "Bạn không có quyền thực hiện thao tác này.",
    NOT_FOUND: "Không tìm thấy nội dung yêu cầu.",
    UNAUTHENTICATED: "Phiên đăng nhập đã hết hạn.",
  };
  return messages[code] ?? "Đã xảy ra lỗi. Vui lòng thử lại.";
}

async function fetchModeration(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof TypeError || /failed to fetch|load failed|networkerror/i.test(message)) {
      throw new Error("Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.");
    }
    throw error;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  headers.set("accept", "application/json");
  if (method === "POST" || method === "DELETE") {
    const sessionResponse = await fetchModeration("/api/v1/auth/session", { cache: "no-store" });
    if (!sessionResponse.ok)
      throw new ModerationApiError(sessionResponse.status, "UNAUTHENTICATED");
    const session = (await sessionResponse.json()) as { csrfToken?: string };
    if (!session.csrfToken) throw new ModerationApiError(401, "UNAUTHENTICATED");
    headers.set("x-csrf-token", session.csrfToken);
  }
  const response = await fetchModeration(path, { ...init, method, headers, cache: "no-store" });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      code?: string;
      errorCode?: string;
      message?: string;
      hint?: string;
      correlationId?: string;
      error?: {
        code?: string;
        errorCode?: string;
        message?: string;
        hint?: string;
        correlationId?: string;
      };
    };
    const apiError = body.error ?? body;
    const code = apiError.code ?? apiError.errorCode ?? "UNKNOWN";
    throw new ModerationApiError(
      response.status,
      code,
      apiError.message ?? moderationErrorMessage(code),
      apiError.hint,
      supportReference(apiError, response.status, response.headers.get("x-correlation-id")),
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
export const getSessionInfo = () => request<SessionInfo>("/api/v1/auth/session");
export async function createReport(input: {
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  note?: string;
}): Promise<ReportResult> {
  const note = input.note?.trim();
  return request("/api/v1/reports", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason,
      ...(note ? { note } : {}),
    }),
  });
}
export const listAliasBlocks = (page: number, size: number, signal?: AbortSignal) =>
  request<PageResult<AliasBlock>>(`/api/v1/alias-blocks?page=${page}&size=${size}`, { signal });
export const createAliasBlock = (input: {
  contextType: BlockContextType;
  contextId: string;
  alias: string;
}) =>
  request<{ blockId: string }>("/api/v1/alias-blocks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
export const deleteAliasBlock = (blockId: string) =>
  request<void>(`/api/v1/alias-blocks/${encodeURIComponent(blockId)}`, { method: "DELETE" });
export const listMySanctions = (signal?: AbortSignal) =>
  request<Sanction[]>("/api/v1/me/sanctions", { signal });
export const createAppeal = (sanctionId: string, explanation: string) =>
  request<{ appealId: string; status: "PENDING" }>(
    `/api/v1/sanctions/${encodeURIComponent(sanctionId)}/appeals`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ explanation: explanation.trim() }),
    },
  );
export function formatModerationDate(value: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("day")}/${part("month")}/${part("year")} ${part("hour")}:${part("minute")} (GMT+7)`;
}
