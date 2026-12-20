"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { Button, Card, EmptyState, ErrorAlert, StatusBadge } from "@/components/ui";
import type { MentorBookingItem } from "./mentor-slots-view";

interface SubmissionDraftResponse {
  readonly booking: MentorBookingItem;
  readonly submission: {
    readonly id: string;
    readonly status: string;
    readonly currentVersionNo: number;
    readonly submittedVersionNo: number | null;
    readonly updatedAt: string;
    readonly content: Record<string, unknown> | null;
    readonly files: readonly {
      readonly id: string;
      readonly originalName: string;
      readonly mimeType: string;
      readonly sizeBytes: number;
      readonly scanStatus: "PENDING" | "CLEAN" | "INFECTED";
      readonly downloadUrl: string | null;
    }[];
  } | null;
}

interface ApiErrorBody {
  readonly message?: string;
}

async function fetchCsrfToken(): Promise<string> {
  const res = await fetch("/api/v1/auth/session", { credentials: "include" });
  if (!res.ok) return "";
  const data = (await res.json()) as { csrfToken?: unknown };
  return typeof data.csrfToken === "string" ? data.csrfToken : "";
}

function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatFieldValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value, null, 2);
}

export function MentorBookingDetailView({ bookingId }: { readonly bookingId: string }) {
  const [data, setData] = useState<SubmissionDraftResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedbackContent, setFeedbackContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDraft = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/mentor/bookings/${encodeURIComponent(bookingId)}/submission-draft`,
        {
          credentials: "include",
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
        throw new Error(body?.message ?? "Không thể tải hồ sơ đội thi.");
      }
      setData((await res.json()) as SubmissionDraftResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đã xảy ra lỗi khi tải dữ liệu.");
    } finally {
      setLoading(false);
    }
  }, [bookingId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadDraft();
    });
    return () => {
      active = false;
    };
  }, [loadDraft]);

  async function handleSubmitFeedback(e: FormEvent) {
    e.preventDefault();
    const trimmed = feedbackContent.trim();
    if (!trimmed) {
      setError("Vui lòng nhập nội dung biên bản góp ý.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const csrfToken = await fetchCsrfToken();
      const res = await fetch(`/api/v1/mentor/bookings/${encodeURIComponent(bookingId)}/feedback`, {
        method: "POST",
        credentials: "include",
        headers: {
          "content-type": "application/json",
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({ content: trimmed }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
        throw new Error(body?.message ?? "Không thể lưu biên bản góp ý.");
      }
      setFeedbackContent("");
      setNotice("Đã lưu biên bản góp ý. Lịch hẹn đã chuyển sang trạng thái hoàn thành.");
      await loadDraft();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể lưu biên bản góp ý.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <p className="text-sm text-muted">Đang tải thông tin buổi cố vấn...</p>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="mx-auto max-w-5xl space-y-4 px-4 py-8">
        <Link href="/mentor/slots" className="text-sm font-medium text-primary hover:underline">
          ← Quay lại khung giờ cố vấn
        </Link>
        {error ? <ErrorAlert title="Không thể mở buổi cố vấn" message={error} /> : null}
      </main>
    );
  }

  const { booking, submission } = data;
  const draftEntries = submission?.content
    ? Object.entries(submission.content).filter(
        ([key]) => key !== "linksSnapshot" && key !== "filesSnapshot",
      )
    : [];

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div>
        <Link href="/mentor/slots" className="text-sm font-medium text-primary hover:underline">
          ← Quay lại khung giờ cố vấn
        </Link>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-foreground">{booking.teamName}</h1>
            <p className="mt-1 text-sm text-muted">
              {booking.competitionTitle} · {booking.roundName} · {formatDateTime(booking.startsAt)}{" "}
              – {formatDateTime(booking.endsAt)}
            </p>
            {booking.location ? (
              <p className="mt-1 text-xs text-muted">Địa điểm / liên kết: {booking.location}</p>
            ) : null}
          </div>
          <StatusBadge
            status={booking.status}
            label={
              booking.status === "DONE"
                ? "Đã góp ý"
                : booking.status === "CANCELLED"
                  ? "Đã hủy"
                  : "Đã đặt"
            }
          />
        </div>
      </div>

      {error ? <ErrorAlert title="Có lỗi xảy ra" message={error} /> : null}
      {notice ? (
        <div
          role="status"
          className="rounded-md border border-success/30 bg-success-subtle px-4 py-3 text-sm text-foreground"
        >
          {notice}
        </div>
      ) : null}

      <Card
        title="Bản nháp hồ sơ của đội (chỉ đọc)"
        headingLevel={2}
        description={
          submission
            ? `Phiên bản ${submission.currentVersionNo} · Cập nhật ${formatDateTime(submission.updatedAt)}`
            : undefined
        }
        className="space-y-4"
      >
        {!submission ? (
          <EmptyState
            title="Đội chưa tạo bản nháp hồ sơ"
            description="Đội thi chưa lưu bản nháp nào ở vòng này. Bạn vẫn có thể ghi biên bản góp ý sau buổi trao đổi."
          />
        ) : (
          <div className="space-y-4">
            {draftEntries.length === 0 ? (
              <p className="text-sm text-muted">Bản nháp chưa có nội dung biểu mẫu.</p>
            ) : (
              <dl className="divide-y divide-border rounded-md border border-border">
                {draftEntries.map(([key, value]) => (
                  <div key={key} className="grid gap-1 px-4 py-3 sm:grid-cols-3 sm:gap-4">
                    <dt className="text-sm font-medium text-muted">{key}</dt>
                    <dd className="whitespace-pre-wrap text-sm text-foreground sm:col-span-2">
                      {formatFieldValue(value)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}

            {submission.files.length > 0 ? (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-foreground">Tệp đính kèm</h3>
                <ul className="divide-y divide-border rounded-md border border-border">
                  {submission.files.map((file) => (
                    <li
                      key={file.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm"
                    >
                      <div>
                        <span className="font-medium text-foreground">{file.originalName}</span>
                        <span className="ml-2 text-xs text-muted">
                          {formatBytes(file.sizeBytes)} · {file.scanStatus}
                        </span>
                      </div>
                      {file.downloadUrl ? (
                        <a
                          href={file.downloadUrl}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          Tải xuống
                        </a>
                      ) : (
                        <span className="text-xs text-muted">Chưa thể tải</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </Card>

      <Card
        title="Biên bản góp ý"
        headingLevel={2}
        description="Góp ý không ảnh hưởng điểm chính thức. Sau khi gửi, lịch hẹn sẽ chuyển sang trạng thái hoàn thành và quan hệ cố vấn được giữ lại để kiểm tra xung đột lợi ích (QT9)."
        className="space-y-4"
      >
        {booking.feedback ? (
          <div className="space-y-2 rounded-md border border-border bg-surface-muted p-4">
            <p className="whitespace-pre-wrap text-sm text-foreground">
              {booking.feedback.content}
            </p>
            <p className="text-xs text-muted">
              Đã ghi lúc {formatDateTime(booking.feedback.createdAt)}
            </p>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              void handleSubmitFeedback(e);
            }}
            className="space-y-3"
          >
            <div>
              <label
                htmlFor="mentor-feedback-content"
                className="mb-1 block text-sm font-medium text-foreground"
              >
                Nội dung góp ý cho đội
              </label>
              <textarea
                id="mentor-feedback-content"
                rows={5}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="Nhận xét về vấn đề, giải pháp, mô hình triển khai và gợi ý cải thiện trước hạn nộp..."
                value={feedbackContent}
                onChange={(e) => setFeedbackContent(e.target.value)}
                maxLength={5000}
                required
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" loading={submitting}>
                {submitting ? "Đang lưu..." : "Gửi biên bản góp ý"}
              </Button>
            </div>
          </form>
        )}
      </Card>
    </main>
  );
}
