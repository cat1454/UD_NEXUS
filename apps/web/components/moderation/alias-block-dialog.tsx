"use client";
import { ConfirmDialog } from "@/components/ui/dialog";
import {
  createAliasBlock,
  ModerationApiError,
  type BlockContextType,
} from "@/lib/moderation/moderation-api-client";
import { useState } from "react";
export function AliasBlockConfirmDialog({
  open,
  onClose,
  contextType,
  contextId,
  alias,
  onBlocked,
}: {
  open: boolean;
  onClose: () => void;
  contextType: BlockContextType;
  contextId: string;
  alias: string;
  onBlocked?: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const result = await createAliasBlock({ contextType, contextId, alias });
      onBlocked?.(result.blockId);
      onClose();
    } catch (e) {
      setError(
        e instanceof ModerationApiError ? e.message : "Không thể kết nối. Vui lòng thử lại.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      onConfirm={() => void confirm()}
      title={`Chặn bí danh ${alias}`}
      description="Bạn sẽ không còn thấy tương tác từ bí danh này trong ngữ cảnh đã chọn; kênh trao đổi tương ứng sẽ bị đóng."
      confirmLabel="Chặn bí danh"
      confirmVariant="danger"
      loading={busy}
    >
      {error && (
        <p role="alert" className="min-w-0 overflow-wrap-anywhere text-danger">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
