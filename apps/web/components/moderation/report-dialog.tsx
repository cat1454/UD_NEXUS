"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import {
  createReport,
  type ReportReason,
  type ReportTargetType,
  ModerationApiError,
} from "@/lib/moderation/moderation-api-client";
const reasons: { value: ReportReason; label: string }[] = [
  { value: "SPAM", label: "Spam" },
  { value: "HARASSMENT", label: "Quấy rối" },
  { value: "PERSONAL_INFO", label: "Thông tin cá nhân" },
  { value: "IDEA_THEFT", label: "Đạo ý tưởng" },
  { value: "INAPPROPRIATE", label: "Nội dung không phù hợp" },
  { value: "OTHER", label: "Lý do khác" },
];
export function ReportDialog({
  open,
  onClose,
  targetType,
  targetId,
  targetLabel = "nội dung này",
  initialReason = "SPAM",
  onSuccess,
  title = "Báo cáo vi phạm",
  description,
  reasons: availableReasons = reasons,
  closeLabel = "Đóng",
  reasonLabel = "Lý do",
  noteLabel = "Ghi chú tùy chọn",
  notePlaceholder,
}: {
  open: boolean;
  onClose: () => void;
  targetType: ReportTargetType;
  targetId: string;
  targetLabel?: string;
  initialReason?: ReportReason;
  onSuccess?: () => void;
  title?: string;
  description?: string;
  reasons?: readonly { value: ReportReason; label: string }[];
  closeLabel?: string;
  reasonLabel?: string;
  noteLabel?: string;
  notePlaceholder?: string;
}) {
  const [reason, setReason] = useState<ReportReason>(initialReason),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<ModerationApiError | Error | null>(null),
    [success, setSuccess] = useState("");
  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const result = await createReport({ targetType, targetId, reason, note });
      setSuccess(
        result.status === "AUTO_HIDDEN"
          ? "Đã ghi nhận báo cáo. Nội dung đã được tự động ẩn."
          : "Đã ghi nhận báo cáo.",
      );
      onSuccess?.();
    } catch (e) {
      setError(
        e instanceof Error
          ? e
          : new Error("Không thể kết nối. Nội dung vẫn được giữ để bạn thử lại."),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description ?? `Báo cáo ${targetLabel}`}
      closeDisabled={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {closeLabel}
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            Gửi báo cáo
          </Button>
        </>
      }
    >
      {error && (
        <ErrorAlert
          message={error.message}
          hint={error instanceof ModerationApiError ? error.hint : undefined}
          correlationId={error instanceof ModerationApiError ? error.correlationId : undefined}
          onRetry={() => void submit()}
          retrying={busy}
        />
      )}
      {success && <p role="status">{success}</p>}
      <label className="block">
        {reasonLabel} <span className="text-danger">*</span>
        <select
          className="min-h-touch w-full rounded-md border p-2"
          value={reason}
          onChange={(e) => setReason(e.target.value as ReportReason)}
        >
          {availableReasons.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        {noteLabel}
        <textarea
          className="min-h-24 w-full rounded-md border p-2"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={notePlaceholder}
        />
      </label>
    </Dialog>
  );
}
