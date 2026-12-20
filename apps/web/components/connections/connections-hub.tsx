"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { z } from "zod";

import { ConfirmDialog, ErrorAlert, StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { requestPortalJson as api } from "@/lib/portal/api-client";

import {
  FEED_BOX_LABELS,
  FEED_STATUS_LABELS,
  formatFeedDateTimeGmt7,
  type FeedConnectionBox,
  type FeedConnectionSummary,
  type FeedContactItem,
} from "./connection-model";

type TabKey = FeedConnectionBox | "CONTACTS";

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

const BOX_ORDER: readonly FeedConnectionBox[] = [
  "OPEN",
  "INCOMING",
  "OUTGOING",
  "EXPIRED",
  "REVEALED",
];

const uuidSchema = z.uuid();

export function ConnectionsHub() {
  const router = useRouter();
  const [tab, setTab] = useState<TabKey>("OPEN");
  const [contactSource, setContactSource] = useState<"" | "FEED" | "DROP">("");
  const [page, setPage] = useState(1);
  const [loaded, setLoaded] = useState<{ tab: TabKey; page: number; result: ConnectionPage }>();
  const connections = loaded?.tab === tab && loaded.page === page ? loaded.result : undefined;
  const [contacts, setContacts] = useState<ContactsPage>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [leaveTarget, setLeaveTarget] = useState<FeedConnectionSummary | null>(null);
  const [version, setVersion] = useState(0);

  // Tiện ích gửi yêu cầu từ commentId khi SC-17 (#127) chưa sẵn có trên nhánh.
  const [commentIdInput, setCommentIdInput] = useState("");
  const [manualBusy, setManualBusy] = useState(false);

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

  async function acceptRequest(connectionId: string) {
    setBusyId(connectionId);
    setError("");
    const r = await api<FeedConnectionSummary>(`/api/v1/connections/${connectionId}/accept`, {
      method: "POST",
    });
    setBusyId(null);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    router.push(`/connections/${encodeURIComponent(connectionId)}` as Route);
  }

  async function confirmLeave() {
    if (
      !leaveTarget ||
      leaveTarget.status !== "REQUESTED" ||
      !connections?.data.some((item) => item === leaveTarget)
    )
      return;
    setBusyId(leaveTarget.connectionId);
    setError("");
    const r = await api(`/api/v1/connections/${leaveTarget.connectionId}/leave`, {
      method: "POST",
    });
    setBusyId(null);
    setLeaveTarget(null);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setNotice("Đã cập nhật yêu cầu / kênh kết nối.");
    setVersion((v) => v + 1);
  }

  async function sendFromComment() {
    const trimmed = commentIdInput.trim();
    if (!uuidSchema.safeParse(trimmed).success) {
      setError("Mã bình luận (commentId) phải là UUID hợp lệ.");
      return;
    }
    setManualBusy(true);
    setError("");
    const r = await api<FeedConnectionSummary>("/api/v1/connections", {
      method: "POST",
      body: { commentId: trimmed },
    });
    setManualBusy(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setCommentIdInput("");
    setNotice("Đã gửi yêu cầu kết nối ẩn danh (chờ đối phương chấp nhận trong 72 giờ).");
    setTab("OUTGOING");
    setPage(1);
    setVersion((v) => v + 1);
  }

  const activeMeta = tab === "CONTACTS" ? contacts?.meta : connections?.meta;

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      <header className="space-y-2 border-b border-border pb-4">
        <h1 className="text-2xl font-bold text-text sm:text-3xl">Kết nối Bảng tin &amp; Liên hệ</h1>
        <p className="text-sm text-muted sm:text-base">
          Quản lý yêu cầu kết nối ẩn danh, kênh trao đổi 72 giờ và danh sách liên hệ đã đồng thuận
          xem danh tính.
        </p>
      </header>

      <nav aria-label="Hộp kết nối" className="flex flex-wrap gap-2">
        {BOX_ORDER.map((box) => (
          <button
            key={box}
            type="button"
            aria-pressed={tab === box}
            className={actionStyles(tab === box ? "primary" : "secondary", "sm")}
            onClick={() => {
              setTab(box);
              setPage(1);
            }}
          >
            {FEED_BOX_LABELS[box]}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={tab === "CONTACTS"}
          className={actionStyles(tab === "CONTACTS" ? "primary" : "secondary", "sm")}
          onClick={() => {
            setTab("CONTACTS");
            setPage(1);
          }}
        >
          Liên hệ đã định danh
        </button>
      </nav>

      {notice && (
        <p
          role="status"
          className="rounded-md border border-border bg-surface-sunken px-3 py-2 text-sm text-text"
        >
          {notice}
        </p>
      )}

      {error && (
        <ErrorAlert message={error} onRetry={() => setVersion((v) => v + 1)} retryLabel="Tải lại" />
      )}

      {tab === "CONTACTS" ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-muted">Nguồn liên hệ:</span>
            {[
              { value: "", label: "Tất cả" },
              { value: "FEED", label: "Bảng tin" },
              { value: "DROP", label: "Phiên ghép đội" },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                aria-pressed={contactSource === option.value}
                className={actionStyles(
                  contactSource === option.value ? "primary" : "secondary",
                  "sm",
                )}
                onClick={() => {
                  setContactSource(option.value as "" | "FEED" | "DROP");
                  setPage(1);
                }}
              >
                {option.label}
              </button>
            ))}
          </div>

          {!contacts && !error && (
            <p role="status" className="text-sm text-muted">
              Đang tải danh sách liên hệ…
            </p>
          )}
          {contacts?.data.length === 0 && (
            <p className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-muted">
              Chưa có liên hệ đã định danh nào trong bộ lọc này.
            </p>
          )}
          {contacts && contacts.data.length > 0 && (
            <ul className="space-y-3">
              {contacts.data.map((contact) => (
                <li
                  key={`${contact.userId}-${contact.source}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4"
                >
                  <div className="space-y-1">
                    <strong className="block text-base text-text">{contact.displayName}</strong>
                    <p className="text-sm text-muted">
                      {contact.university ?? "Chưa rõ trường"} ·{" "}
                      <span className="font-mono text-xs text-text">{contact.contactEmail}</span>
                    </p>
                    <p className="text-xs text-muted">
                      Kết nối lúc {formatFeedDateTimeGmt7(contact.connectedAt)}
                    </p>
                  </div>
                  <StatusBadge
                    status={contact.source}
                    label={contact.source === "FEED" ? "Từ Bảng tin" : "Từ Phiên ghép đội"}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section className="space-y-3">
          {!connections && !error && (
            <p role="status" className="text-sm text-muted">
              Đang tải danh sách…
            </p>
          )}
          {connections?.data.length === 0 && (
            <p className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-muted">
              Chưa có mục nào trong hộp &ldquo;{FEED_BOX_LABELS[tab]}&rdquo;.
            </p>
          )}
          {connections && connections.data.length > 0 && (
            <ul className="space-y-3">
              {connections.data.map((item) => (
                <li
                  key={item.connectionId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-base text-text">{item.peerAlias}</strong>
                      <StatusBadge status={item.status} label={FEED_STATUS_LABELS[item.status]} />
                    </div>
                    <p className="text-xs text-muted">
                      {item.status === "REQUESTED"
                        ? `Hạn phản hồi: ${formatFeedDateTimeGmt7(item.requestExpiresAt)}`
                        : item.status === "EXPIRED" && item.choiceDeadlineAt
                          ? `Hạn chọn Xem danh tính: ${formatFeedDateTimeGmt7(item.choiceDeadlineAt)}`
                          : item.expiresAt
                            ? `Hạn trao đổi 72 giờ: ${formatFeedDateTimeGmt7(item.expiresAt)}`
                            : `Cập nhật: ${formatFeedDateTimeGmt7(item.requestExpiresAt)}`}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {tab === "INCOMING" && item.status === "REQUESTED" && (
                      <>
                        <button
                          type="button"
                          className={actionStyles("primary", "sm")}
                          disabled={busyId === item.connectionId}
                          onClick={() => void acceptRequest(item.connectionId)}
                        >
                          Chấp nhận
                        </button>
                        <button
                          type="button"
                          className={actionStyles("secondary", "sm")}
                          disabled={busyId === item.connectionId}
                          onClick={() => setLeaveTarget(item)}
                        >
                          Bỏ qua
                        </button>
                      </>
                    )}
                    {tab === "OUTGOING" && item.status === "REQUESTED" && (
                      <button
                        type="button"
                        className={actionStyles("secondary", "sm")}
                        disabled={busyId === item.connectionId}
                        onClick={() => setLeaveTarget(item)}
                      >
                        Hủy yêu cầu
                      </button>
                    )}
                    {item.status === tab &&
                      (tab === "OPEN" || tab === "EXPIRED" || tab === "REVEALED") && (
                        <Link
                          href={{ pathname: `/connections/${item.connectionId}` }}
                          className={actionStyles("primary", "sm")}
                        >
                          Mở kênh
                        </Link>
                      )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {activeMeta && activeMeta.totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            className={actionStyles("secondary", "sm")}
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Trang trước
          </button>
          <span className="text-sm text-muted">
            Trang {activeMeta.page}/{activeMeta.totalPages}
          </span>
          <button
            type="button"
            className={actionStyles("secondary", "sm")}
            disabled={page >= activeMeta.totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Trang sau
          </button>
        </div>
      )}

      <details className="rounded-xl border border-border bg-surface p-4 text-sm">
        <summary className="cursor-pointer font-medium text-text">
          Gửi yêu cầu kết nối bằng mã bình luận (hỗ trợ khi trang Bảng tin đang phát triển)
        </summary>
        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void sendFromComment();
          }}
        >
          <input
            aria-label="Mã bình luận (commentId)"
            className="min-w-0 flex-1 rounded-md border border-border bg-surface p-2 text-sm text-text"
            placeholder="Nhập UUID của bình luận trên Bảng tin…"
            value={commentIdInput}
            onChange={(e) => setCommentIdInput(e.target.value)}
          />
          <button
            type="submit"
            className={actionStyles("secondary", "sm")}
            disabled={manualBusy || !commentIdInput.trim()}
          >
            {manualBusy ? "Đang gửi…" : "Gửi yêu cầu"}
          </button>
        </form>
      </details>

      <ConfirmDialog
        open={leaveTarget !== null && !!connections?.data.includes(leaveTarget)}
        onClose={() => {
          if (!busyId) setLeaveTarget(null);
        }}
        onConfirm={() => void confirmLeave()}
        title={tab === "INCOMING" ? "Bỏ qua yêu cầu kết nối?" : "Hủy yêu cầu đã gửi?"}
        description="Hệ thống không gửi thông báo từ chối tới đối phương."
        confirmLabel={tab === "INCOMING" ? "Bỏ qua yêu cầu" : "Hủy yêu cầu này"}
        cancelLabel="Giữ lại"
        irreversible
        loading={busyId !== null}
      />
    </main>
  );
}
