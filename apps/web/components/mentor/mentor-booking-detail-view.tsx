"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  Button,
  Card,
  EmptyState,
  ActionError,
  networkActionError,
  ErrorAlert,
  LoadingSkeleton,
  StatusBadge,
  UnsavedChangesGuard,
} from "@/components/ui";
import {
  LINK_CHECK_STATUS_LABELS,
  SUBMISSION_LINK_FIELDS,
  SUBMISSION_TEXT_FIELDS,
} from "@/lib/submissions/workspace-model";
import { supportReference } from "@/lib/support-reference";
import type { MentorBookingItem } from "./mentor-slots-view";
import { formatDateTime } from "./slot-time";

interface SubmissionDraftResponse {
  readonly booking: MentorBookingItem;
  readonly submission: {
    readonly id: string;
    readonly status: string;
    readonly currentVersionNo: number;
    readonly submittedVersionNo: number | null;
    readonly updatedAt: string;
    readonly fields: Record<string, string>;
    readonly links: readonly {
      readonly fieldKey: string;
      readonly url: string;
      readonly checkStatus: string | null;
    }[];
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

interface ApiErrorState {
  readonly message: string;
  readonly hint?: string;
  readonly correlationId?: string | null;
  readonly errorCode?: string;
}

interface ApiErrorBody {
  readonly errorCode?: string;
  readonly message?: string;
  readonly hint?: string;
  readonly correlationId?: string;
}

const TEXT_FIELD_LABELS = new Map(SUBMISSION_TEXT_FIELDS.map((field) => [field.key, field.label]));
const LINK_FIELD_LABELS = new Map(SUBMISSION_LINK_FIELDS.map((field) => [field.key, field.label]));

async function fetchCsrfToken(): Promise<string> {
  const res = await fetch("/api/v1/auth/session", { credentials: "include" });
  if (!res.ok) return "";
  const data = (await res.json()) as { csrfToken?: unknown };
  return typeof data.csrfToken === "string" ? data.csrfToken : "";
}

async function parseApiError(res: Response, fallbackMessage: string): Promise<ApiErrorState> {
  const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
  return {
    message: body?.message ?? fallbackMessage,
    hint: body?.hint,
    errorCode: body?.errorCode,
    correlationId: supportReference(body, res.status, res.headers.get("x-correlation-id")),
  };
}

/** Lỗi tải dữ liệu luôn nằm tại chỗ vì trang chưa có gì để xem. */
function asLoadError(error: ApiErrorState): ApiErrorState {
  return { ...error, errorCode: undefined };
}

const LINK_CHECK_TONE_CLASSES = {
  muted: "bg-surface-sunken text-muted",
  success: "bg-success-subtle text-success",
  warning: "bg-warning-subtle text-warning",
  danger: "bg-danger-subtle text-danger",
} as const;

export function describeLinkCheckStatus(status: string): {
  readonly label: string;
  readonly tone: keyof typeof LINK_CHECK_TONE_CLASSES;
} {
  if (Object.hasOwn(LINK_CHECK_STATUS_LABELS, status)) {
    return LINK_CHECK_STATUS_LABELS[status as keyof typeof LINK_CHECK_STATUS_LABELS];
  }
  return { label: "Chưa xác định", tone: "muted" };
}

export function LinkCheckStatusBadge({ status }: { readonly status: string }) {
  const info = describeLinkCheckStatus(status);
  return (
    <span
      data-tone={info.tone}
      className={`inline-flex w-fit shrink-0 items-center whitespace-nowrap rounded-sm px-2 py-1 text-xs font-medium ${LINK_CHECK_TONE_CLASSES[info.tone]}`}
    >
      {info.label}
    </span>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MentorBookingDetailView({ bookingId }: { readonly bookingId: string }) {
  const [data, setData] = useState<SubmissionDraftResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiErrorState | null>(null);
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
        setError(asLoadError(await parseApiError(res, "Không thể tải hồ sơ đội thi.")));
        return;
      }
      setData((await res.json()) as SubmissionDraftResponse);
    } catch (err) {
      setError({
        message: err instanceof Error ? err.message : "Đã xảy ra lỗi khi tải dữ liệu.",
      });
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
      setError({
        message: "Vui lòng nhập nội dung ghi chú góp ý.",
      });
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
        setError(await parseApiError(res, "Không thể lưu ghi chú góp ý."));
        return;
      }
      setFeedbackContent("");
      setNotice("Đã lưu ghi chú góp ý. Lịch hẹn đã chuyển sang trạng thái hoàn thành.");
      await loadDraft();
    } catch (err) {
      setError(
        networkActionError(err) ?? {
          message: err instanceof Error ? err.message : "Không thể lưu ghi chú góp ý.",
        },
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8">
        <LoadingSkeleton variant="card" count={2} label="Đang tải thông tin buổi cố vấn" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-8">
        <Link href="/mentor/slots" className="text-sm font-medium text-primary hover:underline">
          ← Quay lại khung giờ cố vấn
        </Link>
        {error ? (
          <ErrorAlert
            title="Không thể mở buổi cố vấn"
            message={error.message}
            hint={error.hint}
            correlationId={error.correlationId}
          />
        ) : null}
      </div>
    );
  }

  const { booking, submission } = data;
  const fieldEntries = submission
    ? Object.entries(submission.fields).filter(([, value]) => value.trim().length > 0)
    : [];

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div>
        <Link href="/mentor/slots" className="text-sm font-medium text-primary hover:underline">
          ← Quay lại khung giờ cố vấn
        </Link>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-text">{booking.teamName}</h1>
            <p className="mt-1 text-sm text-muted">
              {booking.competitionTitle} · {booking.roundName} · {formatDateTime(booking.startsAt)}{" "}
              – {formatDateTime(booking.endsAt)}
            </p>
            {booking.location ? (
              <p className="mt-1 text-sm text-muted">Địa điểm / đường dẫn: {booking.location}</p>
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

      <ActionError error={error} title="Có lỗi xảy ra" />
      {notice ? (
        <div
          role="status"
          className="rounded-md border border-success/30 bg-success-subtle px-4 py-3 text-sm text-text"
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
            description="Đội thi chưa lưu bản nháp nào ở vòng này. Bạn vẫn viết được ghi chú góp ý sau buổi trao đổi."
          />
        ) : (
          <div className="space-y-4">
            {fieldEntries.length === 0 ? (
              <p className="text-sm text-muted">Bản nháp chưa có nội dung biểu mẫu.</p>
            ) : (
              <dl className="divide-y divide-border rounded-md border border-border">
                {fieldEntries.map(([key, value]) => (
                  <div key={key} className="grid gap-1 px-4 py-3 sm:grid-cols-3 sm:gap-4">
                    <dt className="text-sm font-medium text-muted">
                      {TEXT_FIELD_LABELS.get(key) ?? key}
                    </dt>
                    <dd className="whitespace-pre-wrap text-sm text-text sm:col-span-2">{value}</dd>
                  </div>
                ))}
              </dl>
            )}

            {submission.links.length > 0 ? (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-text">Đường dẫn tài liệu</h3>
                <ul className="divide-y divide-border rounded-md border border-border">
                  {submission.links.map((link) => (
                    <li
                      key={link.fieldKey}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-text">
                          {LINK_FIELD_LABELS.get(link.fieldKey) ?? link.fieldKey}
                        </div>
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="break-all text-sm text-primary hover:underline"
                        >
                          {link.url}
                        </a>
                      </div>
                      {link.checkStatus ? <LinkCheckStatusBadge status={link.checkStatus} /> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {submission.files.length > 0 ? (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-text">Tệp đính kèm</h3>
                <ul className="divide-y divide-border rounded-md border border-border">
                  {submission.files.map((file) => (
                    <li
                      key={file.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm"
                    >
                      <div>
                        <span className="font-medium text-text">{file.originalName}</span>
                        <span className="ml-2 text-sm text-muted">
                          {formatBytes(file.sizeBytes)} · {file.scanStatus}
                        </span>
                      </div>
                      {file.downloadUrl ? (
                        <a
                          href={file.downloadUrl}
                          className="text-sm font-medium text-primary hover:underline"
                        >
                          Tải xuống
                        </a>
                      ) : (
                        <span className="text-sm text-muted">Chưa thể tải</span>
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
        title="Ghi chú góp ý"
        headingLevel={2}
        description="Góp ý không ảnh hưởng điểm. Sau khi gửi, lịch hẹn được đánh dấu hoàn thành và bạn không chấm được đội này."
        className="space-y-4"
      >
        {booking.feedback ? (
          <div className="space-y-2 rounded-md border border-border bg-surface-sunken p-4">
            <p className="whitespace-pre-wrap text-sm text-text">{booking.feedback.content}</p>
            <p className="text-sm text-muted">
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
                className="mb-1 block text-sm font-medium text-text"
              >
                Nội dung góp ý cho đội
              </label>
              <textarea
                id="mentor-feedback-content"
                rows={5}
                className="w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base text-text focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="Nhận xét về vấn đề, giải pháp, mô hình triển khai và gợi ý cải thiện trước hạn nộp…"
                value={feedbackContent}
                onChange={(e) => setFeedbackContent(e.target.value)}
                maxLength={5000}
                required
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" loading={submitting}>
                {submitting ? "Đang lưu…" : "Gửi ghi chú góp ý"}
              </Button>
            </div>
          </form>
        )}
      </Card>
      <UnsavedChangesGuard when={feedbackContent.trim() !== ""} />
    </div>
  );
}
