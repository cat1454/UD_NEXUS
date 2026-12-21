"use client";
import { ConfirmDialog } from "@/components/ui/dialog";
import {
  createAliasBlock,
  ModerationApiError,
  type BlockContextType,
} from "@/lib/moderation/moderation-api-client";
import { useState } from "react";
import { ErrorAlert } from "@/components/ui/error-alert";
export function AliasBlockConfirmDialog({
  open,
  onClose,
  contextType,
  contextId,
  alias,
  onBlocked,
  onSuccess,
  title,
  description,
  confirmLabel = "Chặn bí danh",
  cancelLabel = "Đóng",
}: {
  open: boolean;
  onClose: () => void;
  contextType: BlockContextType;
  contextId: string;
  alias: string;
  onBlocked?: (id: string) => void;
  onSuccess?: () => void;
  title?: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<ModerationApiError | Error | null>(null);
  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const result = await createAliasBlock({ contextType, contextId, alias });
      onBlocked?.(result.blockId);
      onSuccess?.();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e : new Error("Không thể kết nối. Vui lòng thử lại."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      onConfirm={() => void confirm()}
      title={title ?? `Chặn bí danh ${alias}`}
      description={
        description ??
        "Bạn sẽ không còn thấy tương tác từ bí danh này trong ngữ cảnh đã chọn; kênh trao đổi tương ứng sẽ bị đóng."
      }
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      confirmVariant="danger"
      loading={busy}
    >
      {error && (
        <ErrorAlert
          message={error.message}
          hint={error instanceof ModerationApiError ? error.hint : undefined}
          correlationId={error instanceof ModerationApiError ? error.correlationId : undefined}
          onRetry={() => void confirm()}
          retrying={busy}
        />
      )}
    </ConfirmDialog>
  );
}
