"use client";
// Xem danh tính thật (API-124): bắt buộc nhập lý do, máy chủ ghi nhật ký trước khi trả danh tính (QT12).
import { useId, useState } from "react";

import { Button, Dialog, ErrorAlert } from "@/components/ui";
import { requestPortalJson, type ApiProblem } from "@/lib/portal/api-client";

import { MODERATION_NOTE_MAX_LENGTH, type RevealedIdentity } from "./admin-moderation-model";
import { ReasonField } from "./reason-field";

export interface IdentityRevealDialogProps {
  readonly reportId: string;
  readonly onRevealed: (identity: RevealedIdentity) => void;
  readonly onClose: () => void;
}

export function IdentityRevealDialog({ reportId, onRevealed, onClose }: IdentityRevealDialogProps) {
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<ApiProblem | null>(null);
  const reasonId = useId();

  async function handleReveal() {
    if (submitting) return;
    setSubmitting(true);
    setProblem(null);
    const result = await requestPortalJson<RevealedIdentity>(
      `/api/v1/moderation/reports/${reportId}/identity-reveal`,
      { method: "POST", body: { reason: reason.trim() } },
    );
    setSubmitting(false);
    if (result.ok) onRevealed(result.data);
    else setProblem(result.problem);
  }

  return (
    <Dialog
      open
      onClose={onClose}
      closeDisabled={submitting}
      title="Xem danh tính thật?"
      description="Lý do và tên của bạn được ghi vào nhật ký kiểm toán. Chỉ xem khi cần để xử lý báo cáo này."
      footer={
        <>
          <Button
            variant="secondary"
            disabledReason={submitting ? "Đang xử lý" : undefined}
            onClick={onClose}
          >
            Hủy
          </Button>
          <Button
            loading={submitting}
            disabledReason={reason.trim() === "" ? "Nhập lý do để xem" : undefined}
            onClick={() => void handleReveal()}
          >
            Xem danh tính
          </Button>
        </>
      }
    >
      <ReasonField
        id={reasonId}
        label="Lý do xem danh tính"
        value={reason}
        onChange={setReason}
        placeholder="Ví dụ: Xác minh tái phạm lần 2."
        error={null}
        maxLength={MODERATION_NOTE_MAX_LENGTH}
        disabled={submitting}
      />
      {problem !== null && (
        <ErrorAlert
          title="Chưa xem được danh tính"
          message={problem.message}
          hint={problem.hint}
          correlationId={problem.correlationId}
        />
      )}
    </Dialog>
  );
}
