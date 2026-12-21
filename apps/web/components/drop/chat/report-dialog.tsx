"use client";
// Hộp thoại Báo cáo tin nhắn dùng chung cho mọi kênh có API báo cáo. Nơi gọi chỉ lo gửi yêu cầu và trả
// về thông báo lỗi (hoặc `null` khi thành công); trạng thái chọn lý do, ghi chú và đang gửi nằm ở đây.
import { useId, useState } from "react";

import { Button, Dialog, ErrorAlert } from "@/components/ui";

import { CHAT_REPORT_REASONS, type ChatReportReason } from "./chat-model";

export interface ReportDialogProps {
  readonly open: boolean;
  /** Bí danh người gửi tin bị báo cáo. */
  readonly author: string;
  /** Trích đoạn tin nhắn để người báo cáo chắc mình chọn đúng tin. */
  readonly excerpt?: string;
  readonly onClose: () => void;
  readonly onSubmit: (reason: ChatReportReason, note: string) => Promise<string | null>;
  /** Mặc định "Báo cáo tin nhắn"; Bảng tin dùng "Báo cáo bài đăng". */
  readonly title?: string;
  /** Mặc định "Tin"; Bảng tin dùng "Bài". */
  readonly subject?: string;
}

const fieldClass =
  "mt-2 block min-h-touch w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base text-text hover:border-primary focus:border-primary";

export function ReportDialog({
  open,
  author,
  excerpt,
  onClose,
  onSubmit,
  title = "Báo cáo tin nhắn",
  subject = "Tin",
}: ReportDialogProps) {
  const noteId = useId();
  const [reason, setReason] = useState<ChatReportReason>("HARASSMENT");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError("");
    const problem = await onSubmit(reason, note.trim());
    setBusy(false);
    if (problem) setError(problem);
  }

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={title}
      description={`${subject} của ${author} sẽ được gửi cho bộ phận kiểm duyệt. Người gửi không biết ai đã báo cáo.`}
      closeDisabled={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} aria-disabled={busy || undefined}>
            Hủy
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            {busy ? "Đang gửi…" : "Gửi báo cáo"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {excerpt && (
          <blockquote className="line-clamp-3 rounded-md border-l-4 border-border-control bg-surface-sunken px-3 py-2 text-sm break-words text-text">
            {excerpt}
          </blockquote>
        )}
        {error && <ErrorAlert message={error} />}
        <label className="block text-sm font-medium text-text">
          Lý do
          <select
            className={fieldClass}
            value={reason}
            onChange={(event) => setReason(event.target.value as ChatReportReason)}
          >
            {CHAT_REPORT_REASONS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <div>
          <label htmlFor={noteId} className="block text-sm font-medium text-text">
            Ghi chú thêm (tùy chọn)
          </label>
          <textarea
            id={noteId}
            rows={3}
            className={fieldClass}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Mô tả ngắn điều bạn gặp phải"
          />
        </div>
      </div>
    </Dialog>
  );
}
