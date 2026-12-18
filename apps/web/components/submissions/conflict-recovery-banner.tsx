"use client";
// Biểu ngữ bảo toàn dữ liệu cho hai tình huống nhạy cảm (T-074, QT7):
// 1. Xung đột phiên bản (409 VERSION_CONFLICT): không âm thầm ghi đè; báo rõ phiên bản mới nhất và bản khôi phục máy chủ đã giữ.
// 2. Bản nháp cục bộ chưa lưu còn trên trình duyệt sau khi tải lại/mất mạng: cho người dùng chủ động khôi phục hoặc bỏ.
import { Button, Icon } from "@/components/ui";
import type { LocalDraftSnapshot } from "@/lib/submissions/local-draft-storage";
import { formatVietnamDateTime } from "@/lib/submissions/workspace-model";

export interface VersionConflictBannerProps {
  readonly currentVersion: number;
  readonly recoveryVersion: number;
  readonly reloading: boolean;
  readonly onReloadLatest: () => void;
  readonly onOpenVersionHistory: () => void;
}

export function VersionConflictBanner({
  currentVersion,
  recoveryVersion,
  reloading,
  onReloadLatest,
  onOpenVersionHistory,
}: VersionConflictBannerProps) {
  return (
    <div
      role="alert"
      data-testid="version-conflict-banner"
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
            Phát hiện xung đột phiên bản — nội dung của bạn đã được bảo toàn
          </p>
          <p className="text-sm text-text">
            Thành viên khác vừa cập nhật hồ sơ lên{" "}
            <strong className="font-semibold">phiên bản #{currentVersion}</strong>. Toàn bộ nội dung
            bạn đang soạn đã được lưu an toàn thành{" "}
            <strong className="font-semibold">bản khôi phục #{recoveryVersion}</strong> trên máy chủ
            và không bị ghi đè.
          </p>
          <p className="text-sm text-muted">
            Tải phiên bản mới nhất để tiếp tục đồng bộ, hoặc mở Lịch sử phiên bản để đối chiếu và
            khôi phục bản #{recoveryVersion}.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:pl-11">
        <Button variant="primary" size="sm" loading={reloading} onClick={onReloadLatest}>
          Tải phiên bản mới nhất (#{currentVersion})
        </Button>
        <Button variant="secondary" size="sm" onClick={onOpenVersionHistory}>
          Xem bản khôi phục #{recoveryVersion}
        </Button>
      </div>
    </div>
  );
}

export interface LocalRecoveryBannerProps {
  readonly snapshot: LocalDraftSnapshot;
  readonly serverVersion: number;
  readonly onRestoreLocal: () => void;
  readonly onDiscardLocal: () => void;
}

export function LocalRecoveryBanner({
  snapshot,
  serverVersion,
  onRestoreLocal,
  onDiscardLocal,
}: LocalRecoveryBannerProps) {
  const savedTime = formatVietnamDateTime(new Date(snapshot.updatedAtMs).toISOString());

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="local-recovery-banner"
      className="flex flex-col gap-3 rounded-lg border border-primary/35 bg-primary-subtle p-4 text-text"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface text-primary"
        >
          <Icon name="info" className="size-4" />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-semibold text-primary-hover">
            Tìm thấy bản nháp cục bộ chưa đồng bộ trên trình duyệt này
          </p>
          <p className="text-sm text-text">
            Lưu cục bộ lúc <span className="font-medium">{savedTime}</span> (dựa trên phiên bản #
            {snapshot.baseVersion}; máy chủ hiện ở phiên bản #{serverVersion}). Chọn khôi phục nếu
            bạn muốn đưa nội dung này vào trình soạn thảo.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:pl-11">
        <Button variant="primary" size="sm" onClick={onRestoreLocal}>
          Khôi phục bản nháp cục bộ
        </Button>
        <Button variant="secondary" size="sm" onClick={onDiscardLocal}>
          Giữ bản trên máy chủ
        </Button>
      </div>
    </div>
  );
}
