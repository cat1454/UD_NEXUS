// Biểu ngữ trạng thái quan trọng: hết phiên, xung đột, bản nháp cục bộ, chỉ đọc, dung lượng lớn.
import { ErrorAlert, Icon } from "@/components/ui";
import type { LocalDraftSnapshot } from "@/lib/submissions/local-draft-storage";
import type { SaveUiState } from "@/lib/submissions/workspace-model";

import { LocalRecoveryBanner, VersionConflictBanner } from "../conflict-recovery-banner";

interface WorkspaceBannersProps {
  readonly saveUiState: SaveUiState;
  readonly sessionExpired: boolean;
  readonly reloadingLatest: boolean;
  readonly restoringVersion: number | null;
  readonly localRecoveryOffer: LocalDraftSnapshot | null;
  readonly serverVersion: number;
  readonly editability: { readonly editable: boolean; readonly reason: string | null };
  readonly onReloadLatest: () => void;
  readonly onOpenVersionHistory: () => void;
  readonly onRestoreLocal: () => void;
  readonly onDiscardLocal: () => void;
  readonly onRetrySave: () => void;
}

export function WorkspaceBanners({
  saveUiState,
  sessionExpired,
  reloadingLatest,
  restoringVersion,
  localRecoveryOffer,
  serverVersion,
  editability,
  onReloadLatest,
  onOpenVersionHistory,
  onRestoreLocal,
  onDiscardLocal,
  onRetrySave,
}: WorkspaceBannersProps) {
  return (
    <div className="space-y-3">
      {sessionExpired && (
        <ErrorAlert
          title="Phiên đăng nhập đã hết hạn"
          message="Không thể đồng bộ hồ sơ lên máy chủ vì phiên làm việc đã kết thúc."
          hint="Nội dung chưa lưu vẫn được giữ cục bộ trên trình duyệt này. Đăng nhập lại rồi mở lại trang để khôi phục."
        />
      )}

      {saveUiState.phase === "conflict" && (
        <VersionConflictBanner
          currentVersion={saveUiState.currentVersion}
          recoveryVersion={saveUiState.recoveryVersion}
          reloading={reloadingLatest}
          onReloadLatest={onReloadLatest}
          onOpenVersionHistory={onOpenVersionHistory}
        />
      )}

      {saveUiState.phase === "version_limit_reached" && (
        <div
          role="alert"
          data-testid="version-limit-banner"
          className="flex flex-col gap-3 rounded-lg border border-warning-strong bg-warning-subtle p-4 text-text"
        >
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface text-warning-strong"
            >
              <Icon name="alert" className="size-4" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-semibold text-warning">
                Hồ sơ đã đạt giới hạn phiên bản lưu trữ trên máy chủ
              </p>
              <p className="text-sm text-text">{saveUiState.message}</p>
              <p className="text-sm text-muted">
                {saveUiState.hint} Nội dung bạn đang soạn vẫn được giữ an toàn trên trình duyệt này
                (không tạo thêm bản khôi phục trên máy chủ và không xóa lịch sử cũ). Hãy sao lưu nội
                dung cục bộ hoặc tải lại bản mới nhất để tiếp tục bằng tự lưu.
              </p>
            </div>
          </div>
        </div>
      )}

      {restoringVersion !== null && (
        <div
          role="status"
          aria-live="polite"
          data-testid="restoring-banner"
          className="flex items-start gap-2.5 rounded-lg border border-primary/35 bg-primary-subtle p-3.5 text-sm text-primary-hover"
        >
          <Icon name="spinner" className="mt-0.5 size-4 shrink-0" />
          <span>
            Đang khôi phục nội dung từ phiên bản #{restoringVersion} — tạm khóa chỉnh sửa để bảo
            toàn dữ liệu.
          </span>
        </div>
      )}

      {localRecoveryOffer !== null &&
        saveUiState.phase !== "conflict" &&
        saveUiState.phase !== "version_limit_reached" && (
          <LocalRecoveryBanner
            snapshot={localRecoveryOffer}
            serverVersion={serverVersion}
            onRestoreLocal={onRestoreLocal}
            onDiscardLocal={onDiscardLocal}
          />
        )}

      {!editability.editable && editability.reason !== null && (
        <div
          role="status"
          data-testid="readonly-banner"
          className="flex items-start gap-2.5 rounded-lg border border-border bg-surface-sunken p-4 text-sm text-text"
        >
          <Icon name="lock" className="mt-0.5 size-4 shrink-0 text-muted" />
          <span>{editability.reason}</span>
        </div>
      )}

      {saveUiState.phase === "payload_too_large" && (
        <ErrorAlert
          title="Bản nháp vượt quá dung lượng cho phép"
          message={saveUiState.message}
          hint="Rút gọn bớt nội dung văn bản hoặc chuyển tài liệu dài sang đường dẫn công khai ở Phần 3 rồi lưu lại. Bản nháp cục bộ vẫn còn nguyên."
        />
      )}

      {saveUiState.phase === "error" && !sessionExpired && (
        <ErrorAlert
          blocking={false}
          title="Lưu bản nháp chưa thành công"
          message={saveUiState.message}
          hint={saveUiState.hint}
          onRetry={editability.editable ? onRetrySave : undefined}
          retryLabel="Thử lưu lại"
        />
      )}
    </div>
  );
}
