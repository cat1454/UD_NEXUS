"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  StatusBadge,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";
import { AliasAvatar, SourceLine, TimeLeftBar } from "@/components/drop/chat/channel-parts";
import { formatShortDateTime } from "@/components/drop/chat/chat-model";
import { DockLink } from "@/components/chat-dock/dock-link";
import { requestPortalJson as api } from "@/lib/portal/api-client";

import {
  CONNECTIONS_TABS,
  CONNECTIONS_TAB_LABELS,
  FEED_STATUS_LABELS,
  feedBadgeStatus,
  connectionsTabParam,
  describeConnectionTime,
  type ConnectionsTab,
  type FeedConnectionBox,
  type FeedConnectionSummary,
  type FeedContactItem,
} from "./connection-model";

interface PageMeta {
  readonly page: number;
  readonly size: number;
  readonly total: number;
  readonly totalPages: number;
}

interface ConnectionPage {
  readonly data: FeedConnectionSummary[];
  readonly meta: PageMeta;
}

interface ContactsPage {
  readonly data: FeedContactItem[];
  readonly meta: PageMeta;
}

const BOXES: readonly FeedConnectionBox[] = ["OPEN", "INCOMING", "OUTGOING", "EXPIRED", "REVEALED"];

const SOURCE_FILTERS = [
  { value: "", label: "Tất cả" },
  { value: "FEED", label: "Bảng tin" },
  { value: "DROP", label: "Phiên ghép đội" },
] as const;

function useNowMs(intervalMs = 30_000): number {
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    const sync = () => setNowMs(Date.now());
    const init = window.setTimeout(sync, 0);
    const timer = window.setInterval(sync, intervalMs);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(timer);
    };
  }, [intervalMs]);
  return nowMs;
}

export interface ConnectionsHubProps {
  readonly initialTab?: ConnectionsTab;
}

export function ConnectionsHub({ initialTab = "OPEN" }: ConnectionsHubProps) {
  const router = useRouter();
  const nowMs = useNowMs();
  const [tab, setTab] = useState<ConnectionsTab>(initialTab);
  const [contactSource, setContactSource] = useState<"" | "FEED" | "DROP">("");
  const [page, setPage] = useState(1);
  const [loaded, setLoaded] = useState<{
    tab: ConnectionsTab;
    page: number;
    result: ConnectionPage;
  }>();
  const connections = loaded?.tab === tab && loaded.page === page ? loaded.result : undefined;
  const [contacts, setContacts] = useState<ContactsPage>();
  const [counts, setCounts] = useState<Partial<Record<ConnectionsTab, number>>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [leaveTarget, setLeaveTarget] = useState<FeedConnectionSummary | null>(null);
  const [version, setVersion] = useState(0);
  const tabRefs = useRef<Partial<Record<ConnectionsTab, HTMLButtonElement | null>>>({});

  useEffect(() => {
    let alive = true;
    async function load() {
      if (tab === "CONTACTS") {
        const query = new URLSearchParams({ page: String(page), size: "20" });
        if (contactSource) query.set("source", contactSource);
        const r = await api<ContactsPage>(`/api/v1/me/contacts?${query.toString()}`);
        if (!alive) return;
        if (!r.ok) {
          setError(r.problem.message);
          return;
        }
        setError("");
        setContacts(r.data);
        return;
      }

      const r = await api<ConnectionPage>(`/api/v1/connections?box=${tab}&page=${page}&size=20`);
      if (!alive) return;
      if (!r.ok) {
        setError(r.problem.message);
        return;
      }
      setError("");
      setLoaded({ tab, page, result: r.data });
    }

    void load();
    return () => {
      alive = false;
    };
  }, [contactSource, page, tab, version]);

  // Số đếm trên từng tab: mỗi hộp đọc một trang cỡ 1 để lấy tổng.
  useEffect(() => {
    let alive = true;
    async function loadCounts() {
      const entries = await Promise.all([
        ...BOXES.map(async (box) => {
          const r = await api<ConnectionPage>(`/api/v1/connections?box=${box}&page=1&size=1`);
          return [box, r.ok ? r.data.meta?.total : undefined] as const;
        }),
        (async () => {
          const r = await api<ContactsPage>("/api/v1/me/contacts?page=1&size=1");
          return ["CONTACTS", r.ok ? r.data.meta?.total : undefined] as const;
        })(),
      ]);
      if (!alive) return;
      const next: Partial<Record<ConnectionsTab, number>> = {};
      for (const [key, total] of entries) {
        if (typeof total === "number") next[key] = total;
      }
      setCounts(next);
    }
    void loadCounts();
    return () => {
      alive = false;
    };
  }, [version]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 8000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function selectTab(next: ConnectionsTab, focus = false) {
    setTab(next);
    setPage(1);
    setNotice("");
    const params = new URLSearchParams(window.location.search);
    if (next === "OPEN") params.delete("tab");
    else params.set("tab", connectionsTabParam(next));
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    if (focus) tabRefs.current[next]?.focus();
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    const index = CONNECTIONS_TABS.indexOf(tab);
    let next: ConnectionsTab | undefined;
    if (event.key === "ArrowRight") next = CONNECTIONS_TABS[(index + 1) % CONNECTIONS_TABS.length];
    else if (event.key === "ArrowLeft")
      next = CONNECTIONS_TABS[(index - 1 + CONNECTIONS_TABS.length) % CONNECTIONS_TABS.length];
    else if (event.key === "Home") next = CONNECTIONS_TABS[0];
    else if (event.key === "End") next = CONNECTIONS_TABS[CONNECTIONS_TABS.length - 1];
    if (!next) return;
    event.preventDefault();
    selectTab(next, true);
  }

  async function acceptRequest(item: FeedConnectionSummary) {
    setBusyId(item.connectionId);
    setError("");
    const r = await api<FeedConnectionSummary>(`/api/v1/connections/${item.connectionId}/accept`, {
      method: "POST",
    });
    if (!r.ok) {
      setBusyId(null);
      setError(r.problem.message);
      return;
    }
    setNotice(`Đã chấp nhận ${item.peerAlias}. Đang mở kênh trò chuyện…`);
    router.push(`/connections/${encodeURIComponent(item.connectionId)}` as Route);
  }

  async function confirmLeave() {
    if (
      !leaveTarget ||
      leaveTarget.status !== "REQUESTED" ||
      !connections?.data.some((item) => item === leaveTarget)
    )
      return;
    const target = leaveTarget;
    const incoming = tab === "INCOMING";
    setBusyId(target.connectionId);
    setError("");
    const r = await api(`/api/v1/connections/${target.connectionId}/leave`, {
      method: "POST",
    });
    setBusyId(null);
    setLeaveTarget(null);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setNotice(
      incoming
        ? `Đã bỏ qua yêu cầu của ${target.peerAlias}. Bạn ấy không nhận thông báo từ chối.`
        : `Đã hủy yêu cầu gửi tới ${target.peerAlias}.`,
    );
    setVersion((v) => v + 1);
  }

  const activeMeta = tab === "CONTACTS" ? contacts?.meta : connections?.meta;
  const panelLoading = tab === "CONTACTS" ? !contacts : !connections;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <header className="flex flex-col gap-2">
        <nav aria-label="Đường dẫn" className="text-sm text-muted">
          <Link
            href={{ pathname: "/feed" }}
            className="font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
          >
            Bảng tin
          </Link>
          <span aria-hidden="true"> / </span>
          <span className="text-text">Kết nối</span>
        </nav>
        <h1 className="text-2xl text-text sm:text-3xl">Kết nối</h1>
        <p className="text-muted">
          Trò chuyện ẩn danh với người bạn gặp ở Bảng tin. Chỉ thấy tên nhau khi cả hai cùng đồng ý.
        </p>
        <p className="hidden text-sm text-muted lg:pointer-fine:block">
          Bấm vào một cuộc trò chuyện để mở ở góc màn hình. Khung vẫn mở khi bạn sang trang khác,
          nên bạn làm việc khác được trong lúc chờ trả lời.
        </p>
        <Link
          href={{ pathname: "/saved-connections" }}
          className="inline-flex min-h-touch w-fit items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Kết nối 7 ngày sau phiên ghép đội
          <Icon name="arrow-right" />
        </Link>
      </header>

      <div
        role="tablist"
        aria-label="Nhóm kết nối"
        className="-mx-4 flex snap-x scroll-px-4 gap-1 overflow-x-auto border-b border-border px-4 max-sm:[mask-image:linear-gradient(to_right,#000_calc(100%-2rem),transparent)] sm:mx-0 sm:px-0"
      >
        {CONNECTIONS_TABS.map((key) => {
          const selected = tab === key;
          const count = counts[key];
          return (
            <button
              key={key}
              ref={(node) => {
                tabRefs.current[key] = node;
              }}
              id={`ket-noi-tab-${key}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls="ket-noi-panel"
              tabIndex={selected ? 0 : -1}
              onKeyDown={handleTabKey}
              onClick={() => selectTab(key)}
              className={cx(
                "inline-flex min-h-touch shrink-0 snap-start items-center gap-2 border-b-3 px-3 text-sm font-medium whitespace-nowrap transition-colors duration-(--duration-fast)",
                selected
                  ? "border-primary text-primary"
                  : "border-transparent text-muted hover:text-text",
              )}
            >
              {CONNECTIONS_TAB_LABELS[key]}
              {count !== undefined && (
                <span
                  className={cx(
                    "inline-flex min-w-6 items-center justify-center rounded-full bg-surface-sunken px-2 text-sm tabular-nums",
                    selected || (key === "INCOMING" && count > 0)
                      ? "font-semibold text-text"
                      : "font-medium text-muted",
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <section
        id="ket-noi-panel"
        role="tabpanel"
        aria-labelledby={`ket-noi-tab-${tab}`}
        className="flex flex-col gap-4"
      >
        {notice && (
          <p
            role="status"
            className="ui-enter flex items-center gap-2 rounded-lg border border-success/40 bg-success-subtle px-4 py-2 text-sm text-text"
          >
            <Icon name="check" className="text-success" />
            {notice}
          </p>
        )}

        {error && (
          <ErrorAlert
            message={error}
            onRetry={() => setVersion((v) => v + 1)}
            retryLabel="Tải lại"
          />
        )}

        {tab === "CONTACTS" && (
          <div role="group" aria-label="Lọc theo nguồn" className="flex flex-wrap gap-2">
            {SOURCE_FILTERS.map((option) => (
              <button
                key={option.label}
                type="button"
                aria-pressed={contactSource === option.value}
                className="inline-flex min-h-touch items-center rounded-full border border-border-control bg-surface px-4 text-sm font-medium text-text transition-colors duration-(--duration-fast) hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary"
                onClick={() => {
                  setContactSource(option.value);
                  setPage(1);
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}

        {panelLoading && !error && (
          <LoadingSkeleton variant="lines" count={4} label="Đang tải danh sách" />
        )}

        {tab === "CONTACTS" && contacts && (
          <ContactsList contacts={contacts.data} filtered={contactSource !== ""} />
        )}

        {tab !== "CONTACTS" && connections && connections.data.length === 0 && (
          <BoxEmptyState box={tab} onShowOpen={() => selectTab("OPEN", true)} />
        )}

        {tab !== "CONTACTS" && connections && connections.data.length > 0 && (
          <ul className="ui-stagger flex flex-col gap-3">
            {connections.data.map((item) => {
              const time = describeConnectionTime(item, nowMs, tab);
              const hasChannel =
                item.status === "OPEN" || item.status === "EXPIRED" || item.status === "REVEALED";
              const showStatus = item.status !== "OPEN" && item.status !== "REQUESTED";
              return (
                <li
                  key={item.connectionId}
                  className={cx(
                    "relative flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-4 shadow-sm",
                    hasChannel && "transition-shadow duration-(--duration-fast) hover:shadow-md",
                  )}
                >
                  <AliasAvatar name={item.peerAlias} />
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {hasChannel ? (
                        <DockLink
                          href={`/connections/${item.connectionId}`}
                          conversation={{
                            kind: "feed",
                            id: item.connectionId,
                            alias: item.peerAlias,
                          }}
                          className="font-semibold text-text no-underline after:absolute after:inset-0 after:rounded-lg hover:text-primary"
                        >
                          {item.peerAlias}
                        </DockLink>
                      ) : (
                        <strong className="font-semibold text-text">{item.peerAlias}</strong>
                      )}
                      {showStatus && (
                        <StatusBadge
                          status={feedBadgeStatus(item.status)}
                          label={FEED_STATUS_LABELS[item.status]}
                        />
                      )}
                    </div>
                    <SourceLine
                      source="Bảng tin"
                      snapshot={time.snapshot}
                      fallback={time.fallback}
                    />
                    <TimeLeftBar snapshot={time.snapshot} className="max-w-xs" />
                  </div>

                  {tab === "INCOMING" && item.status === "REQUESTED" && (
                    <div className="flex w-full gap-2 sm:w-auto">
                      <Button
                        variant="danger-outline"
                        size="sm"
                        className="max-sm:flex-1"
                        aria-disabled={busyId !== null || undefined}
                        onClick={() => setLeaveTarget(item)}
                      >
                        Bỏ qua
                      </Button>
                      <Button
                        size="sm"
                        className="max-sm:flex-1"
                        loading={busyId === item.connectionId}
                        aria-disabled={
                          (busyId !== null && busyId !== item.connectionId) || undefined
                        }
                        onClick={() => void acceptRequest(item)}
                      >
                        {busyId === item.connectionId ? "Đang chấp nhận…" : "Chấp nhận"}
                      </Button>
                    </div>
                  )}
                  {tab === "OUTGOING" && item.status === "REQUESTED" && (
                    <Button
                      variant="danger-outline"
                      size="sm"
                      aria-disabled={busyId !== null || undefined}
                      onClick={() => setLeaveTarget(item)}
                    >
                      Hủy yêu cầu
                    </Button>
                  )}
                  {hasChannel && <Icon name="arrow-right" className="text-muted" />}
                </li>
              );
            })}
          </ul>
        )}

        {activeMeta && activeMeta.totalPages > 1 && (
          <nav aria-label="Phân trang" className="flex items-center justify-center gap-3 pt-2">
            <Button
              variant="secondary"
              size="sm"
              aria-disabled={page <= 1 || undefined}
              className="aria-disabled:opacity-55"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Trang trước
            </Button>
            <span className="text-sm text-muted tabular-nums">
              Trang {activeMeta.page}/{activeMeta.totalPages}
            </span>
            <Button
              variant="secondary"
              size="sm"
              aria-disabled={page >= activeMeta.totalPages || undefined}
              className="aria-disabled:opacity-55"
              onClick={() => setPage((p) => p + 1)}
            >
              Trang sau
            </Button>
          </nav>
        )}
      </section>

      <ConfirmDialog
        open={leaveTarget !== null && !!connections?.data.includes(leaveTarget)}
        onClose={() => {
          if (!busyId) setLeaveTarget(null);
        }}
        onConfirm={() => void confirmLeave()}
        title={
          tab === "INCOMING"
            ? `Bỏ qua yêu cầu của ${leaveTarget?.peerAlias ?? "bạn ấy"}?`
            : `Hủy yêu cầu gửi tới ${leaveTarget?.peerAlias ?? "bạn ấy"}?`
        }
        description="Yêu cầu sẽ đóng lại. Hệ thống không gửi thông báo từ chối tới bên kia."
        confirmLabel={tab === "INCOMING" ? "Bỏ qua yêu cầu" : "Hủy yêu cầu này"}
        cancelLabel="Giữ lại"
        irreversible
        loading={busyId !== null}
      />
    </div>
  );
}

function BoxEmptyState({
  box,
  onShowOpen,
}: {
  readonly box: FeedConnectionBox;
  readonly onShowOpen: () => void;
}) {
  const feedLink = (
    <Link href={{ pathname: "/feed" }} className={actionStyles("primary", "sm")}>
      Đến Bảng tin
    </Link>
  );
  const openButton = (
    <Button variant="secondary" size="sm" onClick={onShowOpen}>
      Xem cuộc trò chuyện
    </Button>
  );
  const copy: Record<FeedConnectionBox, { title: string; description: string }> = {
    OPEN: {
      title: "Chưa có cuộc trò chuyện nào",
      description:
        "Khi bạn chấp nhận một yêu cầu, hoặc yêu cầu của bạn được chấp nhận, kênh 72 giờ sẽ hiện ở đây.",
    },
    INCOMING: {
      title: "Không có yêu cầu nào đang chờ",
      description:
        "Khi ai đó muốn trò chuyện với bạn từ bình luận ở Bảng tin, yêu cầu sẽ hiện ở đây.",
    },
    OUTGOING: {
      title: "Bạn chưa gửi yêu cầu nào",
      description: "Gửi yêu cầu kết nối từ nút trên một bình luận ở Bảng tin.",
    },
    EXPIRED: {
      title: "Không có kênh nào chờ chọn danh tính",
      description:
        "Kênh hết 72 giờ sẽ nằm ở đây thêm 24 giờ để hai bạn quyết định có xem danh tính nhau không.",
    },
    REVEALED: {
      title: "Chưa có kênh nào đã xem danh tính",
      description: "Khi cả hai cùng bật Xem danh tính, kênh sẽ chuyển vào đây.",
    },
  };
  const action = box === "EXPIRED" || box === "REVEALED" ? openButton : feedLink;
  return (
    <EmptyState
      headingLevel={2}
      icon={box === "INCOMING" || box === "OUTGOING" ? "inbox" : "chat"}
      title={copy[box].title}
      description={copy[box].description}
      action={action}
    />
  );
}

function ContactsList({
  contacts,
  filtered,
}: {
  readonly contacts: readonly FeedContactItem[];
  readonly filtered: boolean;
}) {
  if (contacts.length === 0) {
    return (
      <EmptyState
        headingLevel={2}
        title={filtered ? "Không có liên hệ nào từ nguồn này" : "Danh bạ đang trống"}
        description="Người bạn đã cùng đồng ý xem danh tính, ở Bảng tin hoặc Phiên ghép đội, sẽ nằm ở đây."
        action={
          <Link
            href={{ pathname: "/saved-connections" }}
            className={actionStyles("secondary", "sm")}
          >
            Xem kết nối 7 ngày
          </Link>
        }
      />
    );
  }
  return (
    <ul className="ui-stagger flex flex-col gap-3">
      {contacts.map((contact) => (
        <li
          key={`${contact.userId}-${contact.source}`}
          className="flex items-start gap-3 rounded-lg border border-border bg-surface p-4 shadow-sm"
        >
          <AliasAvatar name={contact.displayName} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-text">{contact.displayName}</strong>
              <StatusBadge
                status={contact.source}
                label={contact.source === "FEED" ? "Từ Bảng tin" : "Từ Phiên ghép đội"}
              />
            </div>
            <p className="text-sm text-muted">{contact.university ?? "Chưa rõ trường"}</p>
            <a
              href={`mailto:${contact.contactEmail}`}
              className="w-fit text-sm font-medium break-all text-primary underline-offset-4 hover:underline"
            >
              {contact.contactEmail}
            </a>
            <p className="text-sm text-muted">
              Kết nối lúc {formatShortDateTime(contact.connectedAt)}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
