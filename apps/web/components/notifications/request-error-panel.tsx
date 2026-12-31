import { Button } from "@/components/ui/button";

import type { ApiError } from "./notification-api";

/** Lỗi của một nhóm việc trên màn Thông báo, kèm nút làm lại đúng việc đó. */
export function RequestErrorPanel({
  error,
  onRetry,
}: {
  readonly error: ApiError;
  readonly onRetry?: () => void;
}) {
  return (
    <section
      role="alert"
      className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-danger bg-danger-subtle p-4"
    >
      <div className="min-w-0 flex-1">
        <p className="font-medium text-danger">{error.message ?? "Đã xảy ra lỗi."}</p>
        <p className="text-sm text-text">{error.hint ?? "Vui lòng thử lại sau."}</p>
        {error.correlationId && (
          <p className="text-sm break-all text-muted">Mã tham chiếu: {error.correlationId}</p>
        )}
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Thử lại
        </Button>
      )}
    </section>
  );
}
