"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

type Notice = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};
type Pref = { eventGroup: string; channels: string[] };
type ApiError = { message?: string; hint?: string; errorCode?: string; correlationId?: string };
class NotificationRequestError extends Error {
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
type NotificationResponse = {
  data: Notice[];
  meta: { total: number; page: number; size: number; totalPages: number };
  unreadCount: number;
};
type PreferencesResponse = { preferences: Pref[] };

const GROUPS: Record<string, string> = {
  DROP_REMINDER: "Nhắc phiên ghép đội",
  REVEAL_ACCEPTED: "Đối tác chấp thuận",
  DEADLINE: "Hạn nộp",
  RESULTS: "Công bố kết quả",
  ROLE_EVENTS: "Sự kiện theo vai trò",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNotice(value: unknown): value is Notice {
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

function isNotificationResponse(value: unknown): value is NotificationResponse {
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

function isPreferencesResponse(value: unknown): value is PreferencesResponse {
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

function isCsrfResponse(value: unknown): value is { csrfToken: string } {
  return isRecord(value) && typeof value.csrfToken === "string";
}

async function parseJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function parseApiError(value: unknown, fallback = "Đã xảy ra lỗi."): ApiError {
  if (!isRecord(value)) return { message: fallback };
  return {
    message: typeof value.message === "string" ? value.message : fallback,
    hint: typeof value.hint === "string" ? value.hint : undefined,
    errorCode: typeof value.errorCode === "string" ? value.errorCode : undefined,
    correlationId: typeof value.correlationId === "string" ? value.correlationId : undefined,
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

function syncUnreadCount(count: number): void {
  window.dispatchEvent(new CustomEvent("ud:notification-count", { detail: count }));
}

export function NotificationsView({ isSuspended = false }: { isSuspended?: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<"list" | "settings">("list");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Notice[]>([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, size: 10, totalPages: 0 });
  const [unread, setUnread] = useState(0);
  const [busy, setBusy] = useState<string[]>([]);
  const [allBusy, setAllBusy] = useState(false);
  const [prefs, setPrefs] = useState<Pref[]>([]);
  const [savedPrefs, setSavedPrefs] = useState<Pref[]>([]);
  const [saving, setSaving] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [retry, setRetry] = useState(0);
  const [suspended, setSuspended] = useState(isSuspended);
  const requestKey = `${unreadOnly}:${page}:${retry}`;
  const loading = loadedKey !== requestKey;

  const get = useCallback(
    async <T,>(
      url: string,
      isResponse: (value: unknown) => value is T,
      signal?: AbortSignal,
    ): Promise<T> => {
      const response = await fetch(url, {
        credentials: "same-origin",
        signal,
        cache: "no-store",
      });
      if (response.status === 401) {
        router.replace("/login?returnTo=/notifications");
        throw new NotificationRequestError({ message: "Đang chuyển tới đăng nhập" });
      }
      const body = await parseJson(response);
      if (!response.ok) {
        const apiError = parseApiError(body, "Không thể tải dữ liệu.");
        if (apiError.errorCode === "ACCOUNT_SUSPENDED") setSuspended(true);
        throw new NotificationRequestError(apiError);
      }
      if (!isResponse(body)) {
        throw new NotificationRequestError({ message: "Phản hồi máy chủ không hợp lệ." });
      }
      return body;
    },
    [router],
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve()
      .then(() =>
        get<NotificationResponse>(
          `/api/v1/notifications?unreadOnly=${unreadOnly}&page=${page}&size=10`,
          isNotificationResponse,
          controller.signal,
        ),
      )
      .then((response) => {
        setItems(response.data);
        setMeta(response.meta);
        setUnread(response.unreadCount);
        syncUnreadCount(response.unreadCount);
        setError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (isRecord(err) && err.name === "AbortError") return;
        setError(parseApiError(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadedKey(requestKey);
      });
    return () => controller.abort();
  }, [get, page, requestKey, unreadOnly]);

  useEffect(() => {
    if (tab !== "settings") return;
    const controller = new AbortController();
    void Promise.resolve()
      .then(() =>
        get<PreferencesResponse>(
          "/api/v1/me/notification-preferences",
          isPreferencesResponse,
          controller.signal,
        ),
      )
      .then((response) => {
        setPrefs(response.preferences);
        setSavedPrefs(response.preferences);
        setError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (isRecord(err) && err.name === "AbortError") return;
        setError(parseApiError(err));
      });
    return () => controller.abort();
  }, [get, tab, retry]);

  async function mark(ids?: string[]): Promise<void> {
    if (suspended || allBusy || (ids && ids.some((id) => busy.includes(id)))) return;
    if (ids) setBusy((current) => [...current, ...ids]);
    else setAllBusy(true);
    setError(null);
    try {
      const session = await get<{ csrfToken: string }>("/api/v1/auth/session", isCsrfResponse);
      const response = await fetch("/api/v1/notifications/read", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "X-CSRF-Token": session.csrfToken,
        },
        body: JSON.stringify(ids ? { ids } : { all: true }),
      });
      if (!response.ok) {
        const apiError = parseApiError(await parseJson(response), "Không thể đánh dấu đã đọc.");
        if (apiError.errorCode === "ACCOUNT_SUSPENDED") setSuspended(true);
        throw new NotificationRequestError(apiError);
      }

      if (ids) {
        const readIds = new Set(ids);
        const changedCount = items.filter((item) => readIds.has(item.id) && !item.readAt).length;
        if (unreadOnly) {
          const remaining = items.filter((item) => !readIds.has(item.id));
          const nextTotal = Math.max(0, meta.total - changedCount);
          const nextUnread = Math.max(0, unread - changedCount);
          setItems(remaining);
          setMeta((current) => ({ ...current, total: nextTotal }));
          setUnread(nextUnread);
          syncUnreadCount(nextUnread);
          if (page > 1 && remaining.length === 0) {
            setPage(page - 1);
            setLoadedKey("");
          }
        } else {
          const now = new Date().toISOString();
          setItems((current) =>
            current.map((item) =>
              readIds.has(item.id) ? { ...item, readAt: item.readAt ?? now } : item,
            ),
          );
          const nextUnread = Math.max(0, unread - changedCount);
          setUnread(nextUnread);
          setMeta((current) => ({ ...current, total: Math.max(0, current.total) }));
          syncUnreadCount(nextUnread);
        }
      } else if (unreadOnly) {
        setPage(1);
        setItems([]);
        setMeta((current) => ({ ...current, total: 0, page: 1, totalPages: 0 }));
        setUnread(0);
        setLoadedKey(requestKey);
        syncUnreadCount(0);
      } else {
        const now = new Date().toISOString();
        const changedCount = items.filter((item) => !item.readAt).length;
        setItems((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? now })));
        const nextUnread = Math.max(0, unread - changedCount);
        setUnread(nextUnread);
        syncUnreadCount(nextUnread);
      }
      setError(null);
    } catch (err: unknown) {
      setError(parseApiError(err, "Không thể đánh dấu đã đọc."));
    } finally {
      setBusy((current) => current.filter((id) => !ids?.includes(id)));
      setAllBusy(false);
    }
  }

  async function toggle(group: string, enabled: boolean): Promise<void> {
    if (suspended) return;
    const previous = savedPrefs;
    const next = prefs.map((preference) =>
      preference.eventGroup === group
        ? {
            ...preference,
            channels: enabled
              ? [...new Set([...preference.channels, "EMAIL"])]
              : preference.channels.filter((channel) => channel !== "EMAIL"),
          }
        : preference,
    );
    setPrefs(next);
    setSaving(group);
    setError(null);
    try {
      const session = await get<{ csrfToken: string }>("/api/v1/auth/session", isCsrfResponse);
      const response = await fetch("/api/v1/me/notification-preferences", {
        method: "PUT",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "X-CSRF-Token": session.csrfToken,
        },
        body: JSON.stringify({ preferences: next }),
      });
      const body = await parseJson(response);
      if (!response.ok) {
        const apiError = parseApiError(body, "Không thể lưu tùy chọn.");
        if (apiError.errorCode === "ACCOUNT_SUSPENDED") setSuspended(true);
        throw new NotificationRequestError(apiError);
      }
      if (!isRecord(body) || !Array.isArray(body.preferences)) {
        throw new NotificationRequestError({ message: "Phản hồi tùy chọn không hợp lệ." });
      }
      const saved = body.preferences as Pref[];
      setPrefs(saved);
      setSavedPrefs(saved);
      setError(null);
    } catch (err: unknown) {
      setPrefs(previous);
      setError(parseApiError(err, "Không thể lưu tùy chọn."));
    } finally {
      setSaving(null);
    }
  }

  function retryLoad(): void {
    setError(null);
    setLoadedKey("");
    setRetry((current) => current + 1);
  }

  return (
    <main
      id="noi-dung"
      className="mx-auto w-full max-w-5xl min-w-0 px-4 py-6 [overflow-wrap:anywhere]"
    >
      <header className="mb-5">
        <h1 className="text-2xl font-bold">Thông báo</h1>
        <p className="mt-1 text-muted">Theo dõi cập nhật và tùy chọn kênh nhận.</p>
      </header>

      {suspended && (
        <section role="status" className="mb-4 rounded-lg border border-danger p-4">
          Tài khoản của bạn đang bị khóa. Các thao tác thông báo đã bị vô hiệu hóa.
        </section>
      )}

      <div role="tablist" aria-label="Thông báo" className="mb-4 flex flex-wrap gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "list"}
          className="min-h-touch rounded-md border px-4"
          onClick={() => setTab("list")}
        >
          Danh sách
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "settings"}
          className="min-h-touch rounded-md border px-4"
          onClick={() => setTab("settings")}
        >
          Cài đặt kênh nhận
        </button>
      </div>

      {error && (
        <section role="alert" className="mb-4 min-w-0 rounded-lg border border-danger p-4">
          <p>{error.message ?? "Đã xảy ra lỗi."}</p>
          <p>{error.hint ?? "Vui lòng thử lại sau."}</p>
          <button type="button" className="min-h-touch underline" onClick={retryLoad}>
            Thử lại
          </button>
          <p className="break-all text-sm">Mã yêu cầu: {error.correlationId ?? "Không có"}</p>
        </section>
      )}

      {tab === "list" ? (
        <section aria-label="Danh sách thông báo" className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="min-h-touch rounded border px-3"
              aria-pressed={!unreadOnly}
              onClick={() => {
                setUnreadOnly(false);
                setPage(1);
              }}
            >
              Tất cả
            </button>
            <button
              type="button"
              className="min-h-touch rounded border px-3"
              aria-pressed={unreadOnly}
              onClick={() => {
                setUnreadOnly(true);
                setPage(1);
              }}
            >
              Chưa đọc
            </button>
            <button
              type="button"
              disabled={suspended || allBusy || unread === 0}
              className="min-h-touch rounded bg-primary px-3 text-white disabled:opacity-50"
              onClick={() => {
                void mark();
              }}
            >
              Đánh dấu tất cả đã đọc
            </button>
          </div>

          {loading ? (
            <div
              aria-label="Đang tải"
              className="h-48 animate-pulse rounded-lg bg-surface-sunken"
            />
          ) : items.length === 0 ? (
            <p className="rounded-lg border p-8 text-center">Bạn đã xem hết thông báo</p>
          ) : (
            <ul className="min-w-0 divide-y rounded-lg border">
              {items.map((notice) => {
                const href = safeNotificationLink(notice.link);
                return (
                  <li key={notice.id} className="min-w-0 p-4">
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 [overflow-wrap:anywhere]">
                        <p className="font-semibold">{notice.title}</p>
                        <p className="mt-1 whitespace-pre-wrap text-muted">{notice.body}</p>
                        {href && (
                          <Link
                            className="mt-2 inline-flex min-h-touch items-center underline"
                            href={href as never}
                          >
                            Mở nội dung
                          </Link>
                        )}
                        <p className="mt-2 text-sm text-muted">
                          {formatNotificationTime(notice.createdAt)}
                        </p>
                      </div>
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="rounded border px-2 py-1 text-xs">
                          {notice.readAt ? "Đã đọc" : "Chưa đọc"}
                        </span>
                        {!notice.readAt && (
                          <button
                            type="button"
                            disabled={suspended || allBusy || busy.includes(notice.id)}
                            className="min-h-touch rounded border px-3 disabled:opacity-50"
                            onClick={() => {
                              void mark([notice.id]);
                            }}
                          >
                            Đánh dấu đã đọc
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mt-4 flex items-center justify-between gap-2">
            <button
              type="button"
              className="min-h-touch rounded border px-4"
              disabled={page <= 1 || loading}
              onClick={() => setPage((current) => current - 1)}
            >
              Trang trước
            </button>
            <span>
              Trang {meta.page} / {Math.max(1, meta.totalPages)}
            </span>
            <button
              type="button"
              className="min-h-touch rounded border px-4"
              disabled={page >= meta.totalPages || loading}
              onClick={() => setPage((current) => current + 1)}
            >
              Trang sau
            </button>
          </div>
        </section>
      ) : (
        <section aria-label="Cài đặt kênh nhận" className="min-w-0">
          <p className="mb-4 text-muted">
            Trong ứng dụng luôn bật. Email có thể bật hoặc tắt theo nhóm. Web Push và Zalo hiện chưa
            được gửi bởi hệ thống.
          </p>
          <div className="space-y-3">
            {prefs.map((preference) => (
              <article key={preference.eventGroup} className="min-w-0 rounded-lg border p-4">
                <h2 className="font-semibold">
                  {GROUPS[preference.eventGroup] ?? preference.eventGroup}
                </h2>
                <label className="mt-3 flex min-h-touch items-center gap-3">
                  <input
                    type="checkbox"
                    checked
                    disabled
                    aria-label="Thông báo trong ứng dụng luôn bật"
                  />
                  Trong ứng dụng (luôn bật)
                </label>
                <label className="flex min-h-touch items-center gap-3">
                  <input
                    type="checkbox"
                    checked={preference.channels.includes("EMAIL")}
                    disabled={suspended || saving !== null}
                    onChange={(event) => {
                      void toggle(preference.eventGroup, event.target.checked);
                    }}
                  />
                  Email{saving === preference.eventGroup && <span role="status">Đang lưu…</span>}
                </label>
              </article>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
