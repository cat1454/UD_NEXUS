"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";

import { actionStyles, disabledStyles } from "@/components/ui/action-styles";
import { Button } from "@/components/ui/button";
import { nextTabIndex } from "@/components/ui/tab-keys";
import { isRecord } from "@/lib/is-record";
import { PUSH_SUBSCRIPTIONS_URL } from "@/lib/push/client";

import { NoticeList } from "./notice-list";
import {
  NotificationRequestError,
  isCsrfResponse,
  isNotificationResponse,
  isPreferencesResponse,
  parseApiError,
  parseJson,
  type ApiError,
  type Notice,
  type NotificationResponse,
  type PreferencesResponse,
} from "./notification-api";
import { PreferencesPanel } from "./preferences-panel";
import { RequestErrorPanel } from "./request-error-panel";

const PREFERENCES_URL = "/api/v1/me/notification-preferences";
type Tab = "list" | "settings";
const TAB_ORDER: readonly Tab[] = ["list", "settings"];
const TAB_CLASS =
  "-mb-px min-h-touch rounded-none border-b-2 border-transparent px-4 text-sm not-aria-selected:text-muted hover:bg-transparent hover:text-text aria-selected:border-primary aria-selected:font-semibold aria-selected:text-primary";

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
  const [tab, setTab] = useState<Tab>("list");
  const [hasOpenedSettings, setHasOpenedSettings] = useState(tab === "settings");
  if (tab === "settings" && !hasOpenedSettings) setHasOpenedSettings(true);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Notice[]>([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, size: 10, totalPages: 0 });
  const [unread, setUnread] = useState(0);
  const [busy, setBusy] = useState<string[]>([]);
  const [allBusy, setAllBusy] = useState(false);
  const inFlightReads = useRef(0);
  const [loadedKey, setLoadedKey] = useState("");
  /** Bộ lọc và trang của những dòng đang hiện; tải lại lỗi thì giữ dòng cũ thay vì xóa trắng. */
  const [itemsKey, setItemsKey] = useState("");
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [markError, setMarkError] = useState<{ error: ApiError; ids?: string[] } | null>(null);
  const [retry, setRetry] = useState(0);
  const noUnread = !(unread > 0 || items.some((item) => !item.readAt));
  const [apiSuspended, setApiSuspended] = useState(false);
  const suspended = isSuspended || apiSuspended;
  const viewKey = `${unreadOnly}:${page}`;
  const requestKey = `${viewKey}:${retry}`;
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
        setItemsKey(viewKey);
        setLoadError(null);
        setMeta(response.meta);
        setUnread(response.unreadCount);
        syncUnreadCount(response.unreadCount);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (isRecord(err) && err.name === "AbortError") return;
        setLoadError(parseApiError(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadedKey(requestKey);
      });
    return () => controller.abort();
  }, [get, page, requestKey, unreadOnly, suspended, refresh, viewKey]);

  /** Gửi một thay đổi kèm mã CSRF; lỗi được ném dạng `NotificationRequestError`. */
  const send = useCallback(
    async (method: string, url: string, body: unknown, fallback: string): Promise<unknown> => {
      const session = await get<{ csrfToken: string }>("/api/v1/auth/session", isCsrfResponse);
      const response = await fetch(url, {
        method,
        credentials: "same-origin",
        headers: { "content-type": "application/json", "X-CSRF-Token": session.csrfToken },
        body: JSON.stringify(body),
      });
      const result = await parseJson(response);
      if (!response.ok) {
        const apiError = parseApiError(result, fallback, response.status);
        if (apiError.errorCode === "ACCOUNT_SUSPENDED") setApiSuspended(true);
        throw new NotificationRequestError(apiError);
      }
      return result;
    },
    [get],
  );

  const loadPreferences = useCallback(
    async (signal: AbortSignal) =>
      (await get<PreferencesResponse>(PREFERENCES_URL, isPreferencesResponse, signal)).preferences,
    [get],
  );

  const savePreference = useCallback(
    async (group: string, channels: readonly string[]) => {
      const body = await send(
        "PUT",
        PREFERENCES_URL,
        { preferences: [{ eventGroup: group, channels }] },
        "Không thể lưu tùy chọn.",
      );
      const saved = isPreferencesResponse(body)
        ? body.preferences.find((item) => item.eventGroup === group)
        : undefined;
      if (!saved) {
        throw new NotificationRequestError({ message: "Phản hồi tùy chọn không hợp lệ." });
      }
      return saved.channels;
    },
    [send],
  );

  async function sendPushSubscription(method: "POST" | "DELETE", body: unknown): Promise<void> {
    await send(method, PUSH_SUBSCRIPTIONS_URL, body, "Không thể cập nhật thông báo trên thiết bị.");
  }

  async function mark(ids?: string[]): Promise<void> {
    const hasUnread = unread > 0 || items.some((item) => !item.readAt);
    if (suspended || allBusy || (ids ? ids.some((id) => busy.includes(id)) : !hasUnread)) return;
    if (ids) {
      inFlightReads.current += 1;
      setBusy((current) => [...new Set([...current, ...ids])]);
    } else setAllBusy(true);
    setMarkError(null);
    try {
      await send(
        "POST",
        "/api/v1/notifications/read",
        ids ? { ids } : { all: true },
        "Không thể đánh dấu đã đọc.",
      );
    } catch (err: unknown) {
      setMarkError({ error: parseApiError(err, "Không thể đánh dấu đã đọc."), ids });
    } finally {
      setBusy((current) => current.filter((id) => !ids?.includes(id)));
      if (ids) inFlightReads.current -= 1;
      else setAllBusy(false);
      // Let the list effect reload the current filter and page after concurrent writes.
      if (inFlightReads.current === 0) setRefresh((current) => current + 1);
    }
  }

  function retryLoad(): void {
    setLoadError(null);
    setLoadedKey("");
    setRetry((current) => current + 1);
  }

  function handleTabKey(event: KeyboardEvent<HTMLDivElement>): void {
    const index = nextTabIndex(event.key, TAB_ORDER.indexOf(tab), TAB_ORDER.length);
    const next = index === null ? undefined : TAB_ORDER[index];
    if (!next) return;
    event.preventDefault();
    setTab(next);
    document.getElementById(`notifications-tab-${next}`)?.focus();
  }

  const hasCurrentItems = itemsKey === viewKey;

  if (suspended)
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-6">
        <section role="status" className="rounded-xl border border-danger bg-surface p-6">
          <h1 className="text-xl font-bold">Tài khoản đang bị khóa</h1>
          <p className="mt-2 text-muted">
            Bạn tạm thời không xem và cài đặt thông báo được. Nếu thấy quyết định này chưa đúng, hãy
            gửi khiếu nại.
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
        onKeyDown={handleTabKey}
        className="mb-4 flex flex-wrap gap-1 border-b border-border"
      >
        <Button
          variant="text"
          role="tab"
          id="notifications-tab-list"
          aria-selected={tab === "list"}
          aria-controls={tab === "list" ? "notifications-panel" : undefined}
          tabIndex={tab === "list" ? 0 : -1}
          className={TAB_CLASS}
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
          variant="text"
          role="tab"
          id="notifications-tab-settings"
          aria-selected={tab === "settings"}
          aria-controls={tab === "settings" ? "notifications-panel" : undefined}
          tabIndex={tab === "settings" ? 0 : -1}
          className={TAB_CLASS}
          onClick={() => setTab("settings")}
        >
          Cài đặt kênh nhận
        </Button>
      </div>

      <div
        id="notifications-panel"
        role="tabpanel"
        aria-labelledby={`notifications-tab-${tab}`}
        className="min-w-0"
      >
        {tab === "list" && (
          <section aria-label="Danh sách thông báo" className="min-w-0">
            {loadError && <RequestErrorPanel error={loadError} onRetry={retryLoad} />}
            {markError && (
              <RequestErrorPanel
                error={markError.error}
                onRetry={() => {
                  void mark(markError.ids);
                }}
              />
            )}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-md bg-surface-sunken p-1">
                <Button
                  variant="text"
                  size="sm"
                  aria-pressed={!unreadOnly}
                  className="min-h-touch rounded-sm not-aria-pressed:text-muted hover:bg-surface/70 hover:text-text aria-pressed:bg-surface aria-pressed:font-semibold aria-pressed:text-primary aria-pressed:shadow-xs"
                  onClick={() => {
                    setUnreadOnly(false);
                    setPage(1);
                  }}
                >
                  Tất cả
                </Button>
                <Button
                  variant="text"
                  size="sm"
                  aria-pressed={unreadOnly}
                  className="min-h-touch rounded-sm not-aria-pressed:text-muted hover:bg-surface/70 hover:text-text aria-pressed:bg-surface aria-pressed:font-semibold aria-pressed:text-primary aria-pressed:shadow-xs"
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
                className={`${actionStyles("secondary", "sm")} ${disabledStyles}`}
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
            ) : !hasCurrentItems ? null : items.length === 0 ? (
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
                <p>Bạn đã xem hết thông báo</p>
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
              <NoticeList
                items={items}
                isBusy={(id) => allBusy || busy.includes(id)}
                onMarkRead={(id) => {
                  void mark([id]);
                }}
              />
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
        )}
        {/* Giữ bảng cài đặt gắn sau lần mở đầu để không bị tháo khi đang lưu lúc đổi tab. */}
        {(tab === "settings" || hasOpenedSettings) && (
          <div hidden={tab !== "settings"}>
            <PreferencesPanel
              pushPublicKey={pushPublicKey}
              load={loadPreferences}
              save={savePreference}
              sendPushSubscription={sendPushSubscription}
            />
          </div>
        )}
      </div>
    </div>
  );
}
