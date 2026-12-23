"use client";
// Yêu cầu xóa tài khoản, phải gõ lại cụm từ xác nhận (SC-07, API-13, QT12).
import { ACCOUNT_DELETION_CONFIRM_TEXT, isDeletionConfirmed } from "@ud-nexus/core/data-requests";
import { useState } from "react";

import {
  Button,
  ConfirmDialog,
  ErrorAlert,
  LoadingSkeleton,
  StatusBadge,
  TextField,
} from "@/components/ui";
import type { ApiProblem } from "@/lib/portal/api-client";
import { formatVietnamDateTime } from "@/lib/teams/view-models";

import type { useDataRequest } from "./use-data-request";

const ERASED = [
  "Họ tên, email, MSSV và lời giới thiệu",
  "Bài đăng, bình luận, tin nhắn, đồ án PBL và Thẻ tổng kết",
  "Bản sao dữ liệu chưa tải",
] as const;

const KEPT = [
  "Vai trò trong đội, bài nộp và nhận định đăng ký của đội",
  "Bảng điểm, kết quả thi và nhật ký kiểm toán",
  "Nội dung đang bị báo cáo, cho tới khi báo cáo được kết luận",
] as const;

export function DeletionSection({
  deletion,
}: {
  readonly deletion: ReturnType<typeof useDataRequest>;
}) {
  const { request, isOpen, isLoaded, loadProblem, submit, retry } = deletion;
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [isMismatch, setIsMismatch] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [problem, setProblem] = useState<ApiProblem | null>(null);

  async function handleConfirm() {
    if (isSending) return;
    if (!isDeletionConfirmed(confirmText)) {
      setIsMismatch(true);
      return;
    }
    setIsSending(true);
    const failure = await submit(confirmText);
    setIsSending(false);
    setProblem(failure);
    if (failure === null) setIsDialogOpen(false);
  }

  return (
    <section aria-labelledby="deletion-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="deletion-heading" className="text-xl">
          Xóa tài khoản
        </h2>
        <p className="text-muted">
          Danh tính và nội dung của bạn được ẩn danh hóa. Hồ sơ cuộc thi được giữ lại nhưng không
          còn gắn với tên bạn.
        </p>
      </div>
      {loadProblem !== null && (
        <ErrorAlert
          title="Không tải được trạng thái yêu cầu xóa"
          message={loadProblem.message}
          hint={loadProblem.hint}
          onRetry={retry}
        />
      )}
      {!isLoaded && loadProblem === null && (
        <LoadingSkeleton variant="lines" count={1} label="Đang tải trạng thái yêu cầu xóa" />
      )}
      {isOpen && request !== null && (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-5 shadow-sm"
        >
          <StatusBadge status="PENDING" label="Đang xử lý" />
          <p>
            Đã nhận yêu cầu xóa lúc {formatVietnamDateTime(request.createdAt)}. Xử lý xong, bạn sẽ
            bị đăng xuất trên mọi thiết bị.
          </p>
        </div>
      )}
      {request?.status === "REJECTED" && (
        <ErrorAlert
          blocking={false}
          title="Yêu cầu xóa gần nhất chưa thực hiện được"
          message={request.rejectReason ?? "Tài khoản còn trách nhiệm chưa bàn giao."}
          hint="Xử lý xong thì gửi lại yêu cầu."
        />
      )}
      {isLoaded && !isOpen && (
        <Button
          variant="danger-outline"
          className="self-start max-sm:w-full"
          onClick={() => {
            setConfirmText("");
            setIsMismatch(false);
            setProblem(null);
            setIsDialogOpen(true);
          }}
        >
          Yêu cầu xóa tài khoản…
        </Button>
      )}
      <ConfirmDialog
        open={isDialogOpen}
        onClose={() => setIsDialogOpen(false)}
        onConfirm={() => void handleConfirm()}
        irreversible
        title="Xóa tài khoản UD_NEXUS?"
        description="Không hoàn tác được. Bạn sẽ bị đăng xuất trên mọi thiết bị."
        confirmLabel="Xóa tài khoản của tôi"
        loading={isSending}
      >
        <EffectList title="Bị xóa hoặc ẩn danh hóa" items={ERASED} />
        <EffectList title="Giữ lại, không còn tên bạn" items={KEPT} />
        <TextField
          label={`Gõ "${ACCOUNT_DELETION_CONFIRM_TEXT}" để xác nhận`}
          autoComplete="off"
          value={confirmText}
          error={isMismatch ? `Gõ đúng "${ACCOUNT_DELETION_CONFIRM_TEXT}", viết hoa.` : undefined}
          onChange={(event) => {
            setConfirmText(event.target.value);
            setIsMismatch(false);
          }}
        />
        {problem !== null && <ErrorAlert message={problem.message} hint={problem.hint} />}
      </ConfirmDialog>
    </section>
  );
}

function EffectList({
  title,
  items,
}: {
  readonly title: string;
  readonly items: readonly string[];
}) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-sm font-semibold">{title}</h3>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
