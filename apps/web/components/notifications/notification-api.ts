// Kiểu dữ liệu và phần đọc phản hồi của SC-19.
import { isRecord } from "@/lib/is-record";
import { supportReference } from "@/lib/support-reference";

export type Notice = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};
export type Pref = { eventGroup: string; channels: string[] };
/** Kênh người dùng tự bật tắt; IN_APP luôn bật, Zalo chưa gửi được. */
export type ToggleChannel = "EMAIL" | "WEB_PUSH";
export type ApiError = {
  message?: string;
  hint?: string;
  errorCode?: string;
  correlationId?: string;
};
export class NotificationRequestError extends Error {
  readonly hint?: string;
  readonly errorCode?: string;
  readonly correlationId?: string;

  constructor(error: ApiError) {
    super(error.message ?? "Đã xảy ra lỗi.");
    this.name = "NotificationRequestError";
    this.hint = error.hint;
    this.errorCode = error.errorCode;
    this.correlationId = error.correlationId;
  }
}
export type NotificationResponse = {
  data: Notice[];
  meta: { total: number; page: number; size: number; totalPages: number };
  unreadCount: number;
};
export type PreferencesResponse = { preferences: Pref[] };

export function isNotice(value: unknown): value is Notice {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.type === "string" &&
    typeof value.title === "string" &&
    (typeof value.body === "string" || value.body === null) &&
    (typeof value.link === "string" || value.link === null) &&
    (typeof value.readAt === "string" || value.readAt === null) &&
    typeof value.createdAt === "string"
  );
}

export function isNotificationResponse(value: unknown): value is NotificationResponse {
  return (
    isRecord(value) &&
    Array.isArray(value.data) &&
    value.data.every(isNotice) &&
    isRecord(value.meta) &&
    typeof value.meta.total === "number" &&
    typeof value.meta.page === "number" &&
    typeof value.meta.size === "number" &&
    typeof value.meta.totalPages === "number" &&
    typeof value.unreadCount === "number"
  );
}

export function isPreferencesResponse(value: unknown): value is PreferencesResponse {
  return (
    isRecord(value) &&
    Array.isArray(value.preferences) &&
    value.preferences.every(
      (item) =>
        isRecord(item) &&
        typeof item.eventGroup === "string" &&
        Array.isArray(item.channels) &&
        item.channels.every((channel) => typeof channel === "string"),
    )
  );
}

export function isCsrfResponse(value: unknown): value is { csrfToken: string } {
  return isRecord(value) && typeof value.csrfToken === "string";
}

export async function parseJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export function parseApiError(
  value: unknown,
  fallback = "Đã xảy ra lỗi.",
  status?: number,
): ApiError {
  if (!isRecord(value)) return { message: fallback };
  return {
    message: typeof value.message === "string" ? value.message : fallback,
    hint: typeof value.hint === "string" ? value.hint : undefined,
    errorCode: typeof value.errorCode === "string" ? value.errorCode : undefined,
    // Lỗi đã đọc một lần rồi ném lên thì giữ mã đã lọc, không lọc lại vì khi đó không còn mã HTTP.
    correlationId:
      value instanceof NotificationRequestError
        ? value.correlationId
        : supportReference(value, status),
  };
}

export function formatNotificationTime(date: string): string {
  const value = new Date(date);
  const day = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(value);
  const time = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(value);
  return `${day} ${time} (GMT+7)`;
}

export function safeNotificationLink(path: string | null): string | null {
  return path?.startsWith("/") && !path.startsWith("//") ? path : null;
}
