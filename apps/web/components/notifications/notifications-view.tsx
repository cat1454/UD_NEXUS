"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { actionStyles, disabledStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";
import { PUSH_SUBSCRIPTIONS_URL } from "@/lib/push/client";
import { isRecord } from "@/lib/is-record";
import { supportReference } from "@/lib/support-reference";

import { PushDeviceCard } from "./push-device-card";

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
/** Kênh người dùng tự bật tắt; IN_APP luôn bật, Zalo chưa gửi được. */
type ToggleChannel = "EMAIL" | "WEB_PUSH";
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
const CHANNEL_LABELS: Record<ToggleChannel, string> = { EMAIL: "Email", WEB_PUSH: "Web Push" };
const GROUP_DESCRIPTIONS: Record<string, string> = {
  DROP_REMINDER: "Nhắc về phiên ghép đội sắp diễn ra.",
  REVEAL_ACCEPTED: "Báo khi yêu cầu kết nối được chấp thuận.",
  DEADLINE: "Nhắc hạn nộp hồ sơ và tài liệu.",
  RESULTS: "Báo khi kết quả được công bố.",
  ROLE_EVENTS: "Cập nhật hoạt động liên quan đến vai trò của bạn.",
};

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

function parseApiError(value: unknown, fallback = "Đã xảy ra lỗi.", status?: number): ApiError {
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

function syncUnreadCount(count: number): void {
  window.dispatchEvent(new CustomEvent("ud:notification-count", { detail: count }));
}

export function NotificationsView({
  isSuspended = false,
  pushPublicKey = null,
}: {
  isSuspended?: boolean;
  /** Khóa VAPID công khai; null khi máy chủ chưa bật Web Push. */
  pushPublicKey?: string | null;
}) {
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
  const [saving, setSaving] = useState<Set<string>>(() => new Set());
  const [noticeStatus, setNoticeStatus] = useState("");
  const requestSeq = useRef(new Map<string, number>());
  const inFlightReads = useRef(0);
  const [loadedKey, setLoadedKey] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [retry, setRetry] = useState(0);
  const noUnread = !(unread > 0 || items.some((item) => !item.readAt));
  const [apiSuspended, setApiSuspended] = useState(false);
  const suspended = isSuspended || apiSuspended;
  const channels: readonly ToggleChannel[] = pushPublicKey ? ["EMAIL", "WEB_PUSH"] : ["EMAIL"];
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
      signal?.throwIfAborted();
      if (response.status === 401) {
        router.replace("/login?returnTo=/notifications");
        throw new NotificationRequestError({ message: "Đang chuyển tới đăng nhập" });
      }
      const body = await parseJson(response);
      signal?.throwIfAborted();
      if (!response.ok) {
        const apiError = parseApiError(body, "Không thể tải dữ liệu.", response.status);
        if (apiError.errorCode === "ACCOUNT_SUSPENDED") setApiSuspended(true);
        throw new NotificationRequestError(apiError);
      }
      if (!isResponse(body)) {
        throw new NotificationRequestError({ message: "Phản hồi máy chủ không hợp lệ." });
      }
      return body;
    },
    [router],
  );

  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (suspended) return;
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
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, response.meta.totalPages);
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setItems(response.data);
        setMeta(response.meta);
        setUnread(response.unreadCount);
        syncUnreadCount(response.unreadCount);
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
  }, [get, page, requestKey, unreadOnly, suspended, refresh]);

  useEffect(() => {
    if (tab !== "settings" || suspended) return;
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
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (isRecord(err) && err.name === "AbortError") return;
        setError(parseApiError(err));
      });
    return () => controller.abort();
  }, [get, tab, retry, suspended]);

  async function mark(ids?: string[]): Promise<void> {
    const hasUnread = unread > 0 || items.some((item) => !item.readAt);
    if (suspended || allBusy || (ids ? ids.some((id) => busy.includes(id)) : !hasUnread)) return;
    if (ids) {
      inFlightReads.current += 1;
      setBusy((current) => [...new Set([...current, ...ids])]);
    } else setAllBusy(true);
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
        const apiError = parseApiError(
          await parseJson(response),
          "Không thể đánh dấu đã đọc.",
          response.status,
        );
        if (apiError.errorCode === "ACCOUNT_SUSPENDED") setApiSuspended(true);
        throw new NotificationRequestError(apiError);
      }
    } catch (err: unknown) {
      setError(parseApiError(err, "Không thể đánh dấu đã đọc."));
    } finally {
      setBusy((current) => current.filter((id) => !ids?.includes(id)));
      if (ids) inFlightReads.current -= 1;
      else setAllBusy(false);
      // Let the list effect reload the current filter and page after concurrent writes.
      if (inFlightReads.current === 0) setRefresh((current) => current + 1);
    }
  }

  async function sendPushSubscription(method: "POST" | "DELETE", body: unknown): Promise<void> {
    const session = await get<{ csrfToken: string }>("/api/v1/auth/session", isCsrfResponse);
    const response = await fetch(PUSH_SUBSCRIPTIONS_URL, {
      method,
      credentials: "same-origin",
      headers: { "content-type": "application/json", "X-CSRF-Token": session.csrfToken },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const apiError = parseApiError(
        await parseJson(response),
        "Không thể cập nhật Web Push.",
        response.status,
      );
      if (apiError.errorCode === "ACCOUNT_SUSPENDED") setApiSuspended(true);
      throw new NotificationRequestError(apiError);
    }
  }

  /** Lần đầu bật trên thiết bị thì bật luôn cho mọi nhóm; đã từng chọn nhóm thì giữ nguyên lựa chọn. */
  async function enablePushForGroups(): Promise<void> {
    if (prefs.some((preference) => preference.channels.includes("WEB_PUSH"))) return;
    for (const preference of prefs) await toggle(preference.eventGroup, "WEB_PUSH", true);
  }

  async function toggle(group: string, channel: ToggleChannel, enabled: boolean): Promise<void> {
    if (suspended) return;
    const current = prefs.find((preference) => preference.eventGroup === group);
    if (!current) return;
    const seq = (requestSeq.current.get(group) ?? 0) + 1;
    requestSeq.current.set(group, seq);
    const nextGroup = {
      ...current,
      channels: enabled
        ? [...new Set([...current.channels, channel])]
        : current.channels.filter((item) => item !== channel),
    };
    setPrefs((currentPrefs) =>
      currentPrefs.map((preference) => (preference.eventGroup === group ? nextGroup : preference)),
    );
    setSaving((currentSaving) => new Set(currentSaving).add(group));
    setNoticeStatus("");
    try {
      const session = await get<{ csrfToken: string }>("/api/v1/auth/session", isCsrfResponse);
      const response = await fetch("/api/v1/me/notification-preferences", {
        method: "PUT",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "X-CSRF-Token": session.csrfToken,
        },
        body: JSON.stringify({ preferences: [nextGroup] }),
      });
      const body = await parseJson(response);
      if (!response.ok) {
        const apiError = parseApiError(body, "Không thể lưu tùy chọn.", response.status);
        if (apiError.errorCode === "ACCOUNT_SUSPENDED") setApiSuspended(true);
        throw new NotificationRequestError(apiError);
      }
      if (!isRecord(body) || !Array.isArray(body.preferences)) {
        throw new NotificationRequestError({ message: "Phản hồi tùy chọn không hợp lệ." });
      }
      if (!isPreferencesResponse(body))
        throw new NotificationRequestError({ message: "Phản hồi tùy chọn không hợp lệ." });
      if (requestSeq.current.get(group) === seq) {
        const saved = body.preferences.find((preference) => preference.eventGroup === group);
        if (saved) {
          setPrefs((currentPrefs) =>
            currentPrefs.map((preference) =>
              preference.eventGroup === group ? saved : preference,
            ),
          );
          setSavedPrefs((currentPrefs) =>
            currentPrefs.map((preference) =>
              preference.eventGroup === group ? saved : preference,
            ),
          );
        }
        setNoticeStatus(`Đã cập nhật tùy chọn ${CHANNEL_LABELS[channel]}.`);
      }
    } catch (err: unknown) {
      if (requestSeq.current.get(group) === seq) {
        setPrefs((currentPrefs) =>
          currentPrefs.map((preference) =>
            preference.eventGroup === group
              ? (savedPrefs.find((saved) => saved.eventGroup === group) ?? current)
              : preference,
          ),
        );
        setError(parseApiError(err, "Không thể lưu tùy chọn."));
        setNoticeStatus(`Không thể cập nhật tùy chọn ${CHANNEL_LABELS[channel]}.`);
      }
    } finally {
      if (requestSeq.current.get(group) === seq)
        setSaving((currentSaving) => {
          const next = new Set(currentSaving);
          next.delete(group);
          return next;
        });
    }
  }

  function retryLoad(): void {
    setError(null);
    setLoadedKey("");
    setRetry((current) => current + 1);
  }

  if (suspended)
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-6">
        <section role="status" className="rounded-xl border border-danger bg-surface p-6">
          <h1 className="text-xl font-bold">Tài khoản đang bị khóa</h1>
          <p className="mt-2 text-muted">
            Tính năng xem và cài đặt thông báo tạm thời bị vô hiệu hóa. Nếu cho rằng quyết định này
            chưa đúng, vui lòng gửi khiếu nại để được xem xét.
          </p>
        </section>
      </div>
    );

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 px-4 py-6 [overflow-wrap:anywhere]">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Thông báo</h1>
          <p className="mt-1 text-muted">Theo dõi cập nhật và tùy chọn kênh nhận.</p>
        </div>
      </header>

      <div
        role="tablist"
        aria-label="Thông báo"
        className="mb-4 grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto"
      >
        <Button
          variant="secondary"
          role="tab"
          aria-selected={tab === "list"}
          className="min-h-touch rounded-md border text-sm max-sm:px-2.5 sm:px-4 aria-selected:border-primary aria-selected:bg-primary-subtle aria-selected:font-semibold aria-selected:text-primary aria-selected:hover:border-primary aria-selected:hover:bg-primary-subtle aria-selected:hover:text-primary"
          onClick={() => setTab("list")}
        >
          Thông báo
          {unread > 0 && (
            <span
              aria-hidden="true"
              className="shrink-0 rounded-full bg-danger px-2 py-0.5 text-xs whitespace-nowrap text-white"
            >
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
        <Button
          variant="secondary"
          role="tab"
          aria-selected={tab === "settings"}
          className="min-h-touch rounded-md border text-sm max-sm:px-2.5 sm:px-4 aria-selected:border-primary aria-selected:bg-primary-subtle aria-selected:font-semibold aria-selected:text-primary aria-selected:hover:border-primary aria-selected:hover:bg-primary-subtle aria-selected:hover:text-primary"
          onClick={() => setTab("settings")}
        >
          Cài đặt kênh nhận
        </Button>
      </div>

      {error && (
        <section role="alert" className="mb-4 min-w-0 rounded-lg border border-danger p-4">
          <p>{error.message ?? "Đã xảy ra lỗi."}</p>
          <p>{error.hint ?? "Vui lòng thử lại sau."}</p>
          <Button variant="primary" onClick={retryLoad}>
            Thử lại
          </Button>
          {error.correlationId && (
            <p className="break-all text-sm">Mã tham chiếu: {error.correlationId}</p>
          )}
        </section>
      )}

      {tab === "list" ? (
        <section aria-label="Danh sách thông báo" className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                aria-pressed={!unreadOnly}
                className="aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:font-semibold aria-pressed:text-primary aria-pressed:hover:border-primary aria-pressed:hover:bg-primary-subtle aria-pressed:hover:text-primary"
                onClick={() => {
                  setUnreadOnly(false);
                  setPage(1);
                }}
              >
                Tất cả
              </Button>
              <Button
                variant="secondary"
                size="sm"
                aria-pressed={unreadOnly}
                className="aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:font-semibold aria-pressed:text-primary aria-pressed:hover:border-primary aria-pressed:hover:bg-primary-subtle aria-pressed:hover:text-primary"
                onClick={() => {
                  setUnreadOnly(true);
                  setPage(1);
                }}
              >
                Chưa đọc
              </Button>
            </div>
            <button
              type="button"
              disabled={suspended || allBusy || noUnread}
              title={noUnread ? "Không có thông báo chưa đọc" : undefined}
              className={`${actionStyles("primary")} ${disabledStyles}`}
              onClick={() => {
                void mark();
              }}
            >
              Đánh dấu tất cả đã đọc
            </button>
          </div>

          {loading ? (
            <div
              role="status"
              aria-label="Đang tải"
              className="h-48 animate-pulse rounded-lg bg-surface-sunken"
            />
          ) : error ? null : items.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-8 text-center">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="mx-auto mb-3 size-8 text-muted"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" />
              </svg>
              <p> Bạn đã xem hết thông báo</p>
              {unreadOnly && (
                <Button
                  className="mt-3"
                  variant="text"
                  onClick={() => {
                    setUnreadOnly(false);
                    setPage(1);
                  }}
                >
                  Xem tất cả
                </Button>
              )}
            </div>
          ) : (
            <ul className="min-w-0 divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
              {items.map((notice) => {
                const href = safeNotificationLink(notice.link);
                return (
                  <li
                    key={notice.id}
                    className={`min-w-0 p-4 ${notice.readAt ? "" : "bg-primary-subtle/40"}`}
                  >
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 [overflow-wrap:anywhere]">
                        <p className="font-semibold">
                          {!notice.readAt && (
                            <span className="mr-2 inline-flex items-center gap-1 text-xs text-primary">
                              <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
                              Chưa đọc
                            </span>
                          )}
                          {notice.title}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-muted">{notice.body}</p>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                          {href ? (
                            <Link
                              className="inline-flex min-h-touch items-center gap-1 font-medium text-primary hover:underline"
                              href={{ pathname: href }}
                            >
                              Mở nội dung
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 16 16"
                                className="size-3.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.5"
                              >
                                <path d="M3 8h9M8 4l4 4-4 4" />
                              </svg>
                            </Link>
                          ) : (
                            <span />
                          )}
                          <p className="text-sm text-muted">
                            {formatNotificationTime(notice.createdAt)}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {notice.readAt && <span className="text-xs text-muted">Đã đọc</span>}
                        {!notice.readAt && (
                          <Button
                            variant="secondary"
                            size="sm"
                            className="text-xs md:min-h-0 md:h-8 md:px-3"
                            disabledReason={undefined}
                            aria-disabled={allBusy || busy.includes(notice.id) || undefined}
                            aria-busy={busy.includes(notice.id) || undefined}
                            onClick={() => {
                              void mark([notice.id]);
                            }}
                          >
                            Đánh dấu đã đọc
                          </Button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {meta.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between gap-2">
              <Button
                variant="secondary"
                size="sm"
                aria-disabled={page <= 1 || loading}
                onClick={() => setPage((current) => current - 1)}
              >
                Trang trước
              </Button>
              <span>
                Trang {meta.page} / {Math.max(1, meta.totalPages)}
              </span>
              <Button
                variant="secondary"
                size="sm"
                aria-disabled={page >= meta.totalPages || loading}
                onClick={() => setPage((current) => current + 1)}
              >
                Trang sau
              </Button>
            </div>
          )}
        </section>
      ) : (
        <section aria-label="Cài đặt kênh nhận" className="min-w-0">
          <p aria-live="polite" className="sr-only">
            {noticeStatus}
          </p>
          <div className="grid min-w-0 gap-4 lg:grid-cols-[2fr_1fr]">
            <div className="divide-y divide-border rounded-xl border border-border bg-surface">
              {prefs.map((preference) => (
                <article
                  key={preference.eventGroup}
                  className={cx(
                    "flex min-w-0 gap-x-3 p-4",
                    // Thêm công tắc Web Push thì xếp dọc để mọi hàng thẳng nhau.
                    pushPublicKey ? "flex-col" : "flex-wrap items-center justify-between gap-y-3",
                  )}
                >
                  <div className="min-w-0">
                    <h2 className="font-semibold">
                      {GROUPS[preference.eventGroup] ?? preference.eventGroup}
                    </h2>
                    <p className="mt-1 text-sm text-muted">
                      {GROUP_DESCRIPTIONS[preference.eventGroup] ??
                        "Cập nhật thông báo theo nhóm sự kiện này."}
                    </p>
                  </div>
                  <div className="flex min-h-touch flex-wrap items-center gap-x-4">
                    <span
                      aria-label="Trong ứng dụng luôn bật"
                      className="inline-flex items-center gap-1 text-xs text-muted"
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        className="size-4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                      >
                        <rect x="5" y="10" width="14" height="11" rx="2" />
                        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                      </svg>
                      Trong ứng dụng · Luôn bật
                    </span>
                    {channels.map((channel) => {
                      const id = `pref-${preference.eventGroup}-${channel.toLowerCase()}`;
                      const isOn = preference.channels.includes(channel);
                      return (
                        <label
                          key={channel}
                          htmlFor={id}
                          className="flex min-h-touch items-center gap-2"
                        >
                          <input
                            id={id}
                            type="checkbox"
                            role="switch"
                            checked={isOn}
                            aria-checked={isOn}
                            aria-busy={saving.has(preference.eventGroup) || undefined}
                            disabled={suspended}
                            onChange={(event) => {
                              void toggle(preference.eventGroup, channel, event.target.checked);
                            }}
                          />
                          {CHANNEL_LABELS[channel]}
                        </label>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
            <div className="grid h-fit min-w-0 gap-4 max-lg:contents">
              {pushPublicKey && prefs.length > 0 && (
                <PushDeviceCard
                  publicKey={pushPublicKey}
                  send={sendPushSubscription}
                  onEnabled={enablePushForGroups}
                />
              )}
              <aside className="rounded-xl border border-border bg-surface p-4">
                <h2 className="font-semibold">Về kênh nhận</h2>
                <p className="mt-2 text-sm text-muted">
                  Trong ứng dụng luôn bật. Email có thể bật hoặc tắt theo nhu cầu.{" "}
                  {pushPublicKey
                    ? "Khi đã nhận qua Web Push, bạn không nhận thêm email cho cùng thông báo; email được dùng khi không gửi được Web Push."
                    : "Hệ thống chưa bật Web Push."}
                </p>
                <h2 className="mt-4 font-semibold">Cài Web Push trên iOS</h2>
                <p className="mt-2 text-sm text-muted">
                  Mở trang này bằng Safari, chạm nút Chia sẻ rồi chọn “Thêm vào Màn hình chính” để
                  sẵn sàng nhận Web Push trên iOS.
                </p>
                <h2 className="mt-4 font-semibold">Cài ứng dụng trên Android</h2>
                <p className="mt-2 text-sm text-muted">
                  Mở trang này bằng Chrome, chạm menu ba chấm rồi chọn “Thêm vào màn hình chính”
                  hoặc “Cài đặt ứng dụng”.
                </p>
              </aside>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
