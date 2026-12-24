"use client";
// Thanh tiêu đề tài liệu, ngữ cảnh đội/vòng thi và chỉ báo tự lưu của SC-10 (T-074).
import Link from "next/link";

import { Button, Icon, StatusBadge } from "@/components/ui";
import type {
  SubmissionDetailResponse,
  TeamSpaceContextResponse,
} from "@/lib/submissions/api-client";
import {
  formatVietnamDateTime,
  formatVietnamTimeShort,
  type SaveUiState,
} from "@/lib/submissions/workspace-model";

export function AutosaveStatusPill({
  state,
  currentVersion,
}: {
  readonly state: SaveUiState;
  readonly currentVersion: number;
}) {
  switch (state.phase) {
    case "idle":
      return (
        <span
          role="status"
          aria-live="polite"
          data-testid="autosave-status"
          className="inline-flex items-center gap-1.5 text-sm text-muted"
        >
          <Icon name="check" className="size-4 text-success" />
          <span>{currentVersion > 0 ? `Phiên bản #${currentVersion}` : "Bản nháp sẵn sàng"}</span>
        </span>
      );
    case "dirty":
      return (
        <span
          role="status"
          aria-live="polite"
          data-testid="autosave-status"
          className="inline-flex items-center gap-1.5 text-sm text-muted"
        >
          <Icon name="clock" className="size-4 text-warning-strong" />
          <span>Có thay đổi chưa lưu…</span>
        </span>
      );
    case "saving":
      return (
        <span
          role="status"
          aria-live="polite"
          data-testid="autosave-status"
          className="inline-flex items-center gap-1.5 text-sm text-primary"
        >
          <Icon name="spinner" className="size-4" />
          <span>{state.mode === "MANUAL" ? "Đang lưu bản thủ công…" : "Đang tự lưu…"}</span>
        </span>
      );
    case "saved":
      return (
        <span
          role="status"
          aria-live="polite"
          data-testid="autosave-status"
          className="inline-flex items-center gap-1.5 text-sm text-success"
        >
          <Icon name="check" className="size-4" />
          <span>
            Đã lưu lúc {formatVietnamTimeShort(state.savedAtIso)} · #{state.version}
          </span>
        </span>
      );
    case "rate_limited":
      return (
        <span
          role="status"
          aria-live="polite"
          data-testid="autosave-status"
          className="inline-flex items-center gap-1.5 text-sm text-warning"
        >
          <Icon name="clock" className="size-4 text-warning-strong" />
          <span className="tabular-nums">
            Đang chờ lưu… (thử lại sau {state.retryAfterSeconds} giây)
          </span>
        </span>
      );
    case "offline":
      return (
        <span
          role="status"
          aria-live="polite"
          data-testid="autosave-status"
          className="inline-flex items-center gap-1.5 text-sm text-warning"
        >
          <Icon name="alert" className="size-4 text-warning-strong" />
          <span>Mất kết nối — bản nháp còn trên trình duyệt này</span>
        </span>
      );
    case "conflict":
      return (
        <span
          role="status"
          aria-live="polite"
          data-testid="autosave-status"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-warning"
        >
          <Icon name="alert" className="size-4 text-warning-strong" />
          <span>Có bản mới hơn (#{state.currentVersion})</span>
        </span>
      );
    case "version_limit_reached":
      return (
        <span
          role="status"
          aria-live="polite"
          data-testid="autosave-status"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-warning"
        >
          <Icon name="alert" className="size-4 text-warning-strong" />
          <span>Đạt giới hạn phiên bản — bản nháp còn trên trình duyệt này</span>
        </span>
      );
    case "payload_too_large":
    case "error":
      return (
        <span
          role="status"
          aria-live="polite"
          data-testid="autosave-status"
          className="inline-flex items-center gap-1.5 text-sm text-danger"
        >
          <Icon name="alert" className="size-4" />
          <span>Chưa lưu được — bản nháp còn trên trình duyệt này</span>
        </span>
      );
  }
}

export interface SubmissionWorkspaceHeaderProps {
  readonly team: TeamSpaceContextResponse;
  readonly submission: SubmissionDetailResponse;
  readonly roundLabel: string;
  readonly saveUiState: SaveUiState;
  readonly editable: boolean;
  readonly restoringVersion: number | null;
  readonly hasValidationErrors: boolean;
  readonly reloadingLatest: boolean;
  readonly onManualSave: () => void;
  readonly onReloadLatest: () => void;
}

export function SubmissionWorkspaceHeader({
  team,
  submission,
  roundLabel,
  saveUiState,
  editable,
  restoringVersion,
  hasValidationErrors,
  reloadingLatest,
  onManualSave,
  onReloadLatest,
}: SubmissionWorkspaceHeaderProps) {
  return (
    <header className="space-y-4 rounded-lg border border-border bg-surface p-5 shadow-sm sm:p-6">
      <nav
        aria-label="Đường dẫn"
        className="flex flex-wrap items-center gap-1.5 text-sm text-muted"
      >
        <Link
          href={{ pathname: "/teams" }}
          className="inline-flex min-h-touch items-center text-muted hover:text-primary hover:underline md:min-h-target"
        >
          Đội thi
        </Link>
        <span aria-hidden="true">/</span>
        <Link
          href={{ pathname: `/teams/${team.teamId}` }}
          className="inline-flex min-h-touch items-center text-muted hover:text-primary hover:underline md:min-h-target"
        >
          {team.name}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-medium text-text">{roundLabel}</span>
      </nav>

      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0 space-y-2">
          <p className="text-sm font-medium text-muted">
            {/* Tên vòng đã có ở đường dẫn phía trên, không lặp lại. */}
            {team.competition.title}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-text">Soạn hồ sơ dự thi</h1>
            <StatusBadge status={submission.status} />
          </div>
          <p className="text-sm text-muted">
            <strong className="font-medium text-text">
              {/^đội\b/i.test(team.name.trim()) ? team.name.trim() : `Đội ${team.name.trim()}`}
            </strong>{" "}
            · Vai trò của bạn:{" "}
            <strong className="font-medium text-text">
              {team.myRole === "LEADER" ? "Trưởng nhóm" : "Thành viên"}
            </strong>
            {submission.submittedVersion !== null && submission.submittedAt !== null && (
              <>
                {" "}
                · Đã nộp chính thức{" "}
                <strong className="font-mono font-medium text-success">
                  #{submission.submittedVersion}
                </strong>{" "}
                ({formatVietnamDateTime(submission.submittedAt)})
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <AutosaveStatusPill state={saveUiState} currentVersion={submission.currentVersion} />
          <div className="flex flex-wrap items-center gap-2">
            {editable && (
              <Button
                variant="secondary"
                size="sm"
                loading={saveUiState.phase === "saving" && saveUiState.mode === "MANUAL"}
                disabledReason={
                  restoringVersion !== null
                    ? "Đang khôi phục phiên bản"
                    : saveUiState.phase === "conflict"
                      ? "Xử lý xung đột phiên bản trước"
                      : hasValidationErrors
                        ? "Sửa đường dẫn lỗi trước"
                        : undefined
                }
                onClick={onManualSave}
              >
                Lưu bản thủ công
              </Button>
            )}
            <Button variant="text" size="sm" loading={reloadingLatest} onClick={onReloadLatest}>
              Làm mới
            </Button>
          </div>
        </div>
      </div>
    </header>
  );
}
