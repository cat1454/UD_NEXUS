"use client";
// Khu vực quản lý tệp dự thi trực tiếp trong biểu mẫu SC-10 (N09, QT7, QT12, T-089).
// Tích hợp API-37 (upload), API-38 (GET attachment & DELETE) và làm mới trạng thái quét từ API-28.
// Không tự đánh dấu tệp an toàn ở frontend; không sử dụng URL storage nội bộ trực tiếp.
import { useId, useRef, useState, type ChangeEvent } from "react";

import { Button, ConfirmDialog, ErrorAlert, Icon } from "@/components/ui";
import type { SubmissionFileItem } from "@/lib/submissions/api-client";
import {
  SUBMISSION_ALLOWED_FILE_ACCEPT,
  SUBMISSION_ALLOWED_FILE_FORMATS_LABEL,
  SUBMISSION_FILE_MAX_BYTES,
  SUBMISSION_MAX_FILES_PER_SUBMISSION,
  describeFileScanStatus,
  formatFileSize,
  formatFileTypeLabel,
  getFileActionState,
  hasPendingFiles,
  validateSubmissionFileForUpload,
} from "@/lib/submissions/workspace-model";

export interface FileUiError {
  readonly message: string;
  readonly hint: string;
  readonly correlationId?: string;
}

export interface SubmissionFilesSectionProps {
  readonly files: readonly SubmissionFileItem[];
  readonly editable: boolean;
  readonly editabilityReason?: string | null;
  readonly uploading: boolean;
  readonly uploadingFileName: string | null;
  readonly refreshing: boolean;
  readonly downloadingFileIds: ReadonlySet<string>;
  readonly deletingFileId: string | null;
  readonly uploadError: FileUiError | null;
  readonly uploadSuccessMessage: string | null;
  readonly refreshError: FileUiError | null;
  readonly fileActionErrors: Readonly<Record<string, FileUiError>>;
  readonly fileActionSuccessMessage: string | null;
  readonly onUploadFile: (file: File) => Promise<void>;
  readonly onClientValidationError: (error: FileUiError) => void;
  readonly onClearUploadFeedback: () => void;
  readonly onRefreshFiles: () => Promise<void>;
  readonly onDownloadFile: (file: SubmissionFileItem) => Promise<void>;
  readonly onDeleteFile: (file: SubmissionFileItem) => Promise<boolean>;
}

const SCAN_TONE_CLASSES: Record<"muted" | "success" | "warning" | "danger", string> = {
  muted: "bg-surface-sunken text-muted",
  success: "bg-success-subtle text-success",
  warning: "bg-warning-subtle text-warning",
  danger: "bg-danger-subtle text-danger",
};

function UploadGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-4 shrink-0"
    >
      <path d="M10 13V4M6.5 7.5 10 4l3.5 3.5M4 14v1.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V14" />
    </svg>
  );
}

function DownloadGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-4 shrink-0"
    >
      <path d="M10 3v9M6.5 8.5 10 12l3.5-3.5M4 14v1.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V14" />
    </svg>
  );
}

function TrashGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-4 shrink-0"
    >
      <path d="M4.5 6h11M8 6V4.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V6M6 6l.75 10a1 1 0 0 0 1 .9h4.5a1 1 0 0 0 1-.9L14 6" />
    </svg>
  );
}

function FileGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-4 shrink-0 text-muted"
    >
      <path d="M5.5 2.75h6l3.5 3.5v10a1 1 0 0 1-1 1h-8.5a1 1 0 0 1-1-1v-12.5a1 1 0 0 1 1-1Z" />
      <path d="M11.5 2.75V6.5H15" />
    </svg>
  );
}

export function SubmissionFilesSection({
  files,
  editable,
  editabilityReason,
  uploading,
  uploadingFileName,
  refreshing,
  downloadingFileIds,
  deletingFileId,
  uploadError,
  uploadSuccessMessage,
  refreshError,
  fileActionErrors,
  fileActionSuccessMessage,
  onUploadFile,
  onClientValidationError,
  onClearUploadFeedback,
  onRefreshFiles,
  onDownloadFile,
  onDeleteFile,
}: SubmissionFilesSectionProps) {
  const inputId = useId();
  const helpId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmDeleteFile, setConfirmDeleteFile] = useState<SubmissionFileItem | null>(null);

  const isAtFileLimit = files.length >= SUBMISSION_MAX_FILES_PER_SUBMISSION;
  const maxBytesLabel = formatFileSize(SUBMISSION_FILE_MAX_BYTES);
  const pendingCount = files.filter((file) => file.scanStatus === "PENDING").length;
  const hasPending = hasPendingFiles(files);

  const uploadDisabledReason = uploading
    ? "Đang tải tệp lên…"
    : isAtFileLimit
      ? `Đã đủ ${SUBMISSION_MAX_FILES_PER_SUBMISSION}/${SUBMISSION_MAX_FILES_PER_SUBMISSION} tệp. Xóa bớt tệp chưa chốt để tải tệp mới.`
      : undefined;

  async function handleFileSelection(event: ChangeEvent<HTMLInputElement>) {
    const fileList = event.target.files;
    const selectedFile = fileList && fileList.length > 0 ? fileList[0] : null;
    // Cho phép người dùng chọn lại cùng một tệp sau khi sửa lỗi hoặc xóa.
    event.target.value = "";
    if (!selectedFile || uploading || !editable) return;

    onClearUploadFeedback();
    const validation = validateSubmissionFileForUpload(selectedFile, files.length);
    if (!validation.valid) {
      onClientValidationError({
        message: validation.message,
        hint: validation.hint,
      });
      return;
    }

    await onUploadFile(selectedFile);
  }

  async function handleConfirmDelete() {
    if (confirmDeleteFile === null) return;
    await onDeleteFile(confirmDeleteFile);
    setConfirmDeleteFile(null);
  }

  return (
    <section
      id="section-submission-files"
      aria-labelledby="submission-files-heading"
      className="space-y-4 p-5 sm:p-6"
    >
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Phần 4</p>
          <h2 id="submission-files-heading" className="text-lg font-semibold text-text">
            Tệp đính kèm ({files.length}/{SUBMISSION_MAX_FILES_PER_SUBMISSION})
          </h2>
          <p id={helpId} className="text-sm text-muted">
            Hỗ trợ {SUBMISSION_ALLOWED_FILE_FORMATS_LABEL} · Tối đa {maxBytesLabel}/tệp · Tối đa{" "}
            {SUBMISSION_MAX_FILES_PER_SUBMISSION} tệp mỗi hồ sơ. Máy chủ kiểm tra chữ ký tệp và quét
            an toàn trước khi cho phép tải xuống hoặc nộp chính thức.
          </p>
        </div>

        {files.length > 0 && (
          <Button
            variant="secondary"
            size="sm"
            className="shrink-0 self-start"
            loading={refreshing}
            onClick={() => {
              void onRefreshFiles();
            }}
          >
            Cập nhật trạng thái tệp
          </Button>
        )}
      </header>

      {editable ? (
        <div className="rounded-md border border-dashed border-border-control bg-surface-page p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <label htmlFor={inputId} className="block text-sm font-semibold text-text">
                Chọn tệp dự thi để tải lên
              </label>
              <p className="text-xs text-muted">
                Mỗi lượt tải lên một tệp. Tệp mới sẽ ở trạng thái đang chờ kiểm tra an toàn cho tới
                khi hệ thống quét xong.
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                id={inputId}
                type="file"
                tabIndex={-1}
                accept={SUBMISSION_ALLOWED_FILE_ACCEPT}
                disabled={uploading || isAtFileLimit}
                aria-describedby={helpId}
                aria-label="Chọn tệp dự thi để tải lên"
                onChange={(event) => {
                  void handleFileSelection(event);
                }}
                className="sr-only"
              />
              <Button
                variant="secondary"
                size="md"
                loading={uploading}
                disabledReason={uploadDisabledReason}
                aria-controls={inputId}
                onClick={() => {
                  fileInputRef.current?.click();
                }}
              >
                {!uploading && <UploadGlyph />}
                <span>{uploading ? "Đang tải tệp lên…" : "Chọn tệp tải lên"}</span>
              </Button>
            </div>
          </div>

          {uploading && uploadingFileName && (
            <div
              role="status"
              aria-live="polite"
              data-testid="file-upload-progress"
              className="mt-3 flex items-center gap-2 rounded-md border border-primary/35 bg-primary-subtle px-3 py-2 text-sm text-primary-hover"
            >
              <Icon name="spinner" className="size-4 shrink-0" />
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                Đang tải tệp <strong>{uploadingFileName}</strong> lên máy chủ… Vui lòng không đóng
                trang.
              </span>
            </div>
          )}
        </div>
      ) : (
        <div
          role="status"
          data-testid="files-readonly-notice"
          className="flex items-start gap-2 rounded-md border border-border bg-surface-sunken px-3.5 py-2.5 text-sm text-muted"
        >
          <Icon name="lock" className="mt-0.5 size-4 shrink-0" />
          <span>
            {editabilityReason ??
              "Hồ sơ hiện ở chế độ chỉ đọc nên không thể tải lên hoặc xóa tệp đính kèm."}
          </span>
        </div>
      )}

      {uploadSuccessMessage && (
        <div
          role="status"
          aria-live="polite"
          data-testid="file-upload-success"
          className="flex items-start gap-2 rounded-md border border-warning-strong/40 bg-warning-subtle px-3.5 py-2.5 text-sm text-warning"
        >
          <Icon name="clock" className="mt-0.5 size-4 shrink-0 text-warning-strong" />
          <span className="min-w-0 break-words [overflow-wrap:anywhere]">
            {uploadSuccessMessage}
          </span>
        </div>
      )}

      {fileActionSuccessMessage && (
        <div
          role="status"
          aria-live="polite"
          data-testid="file-action-success"
          className="flex items-start gap-2 rounded-md border border-success/40 bg-success-subtle px-3.5 py-2.5 text-sm text-success"
        >
          <Icon name="check" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words [overflow-wrap:anywhere]">
            {fileActionSuccessMessage}
          </span>
        </div>
      )}

      {uploadError && (
        <ErrorAlert
          blocking={false}
          title="Chưa thể tải tệp lên"
          message={uploadError.message}
          hint={uploadError.hint}
          correlationId={uploadError.correlationId}
        />
      )}

      {refreshError && (
        <ErrorAlert
          blocking={false}
          title="Không cập nhật được trạng thái tệp"
          message={refreshError.message}
          hint={refreshError.hint}
          correlationId={refreshError.correlationId}
          onRetry={() => {
            void onRefreshFiles();
          }}
        />
      )}

      {hasPending && (
        <div
          role="status"
          aria-live="polite"
          data-testid="files-pending-notice"
          className="flex items-start gap-2 rounded-md border border-warning-strong/40 bg-warning-subtle px-3.5 py-2.5 text-sm text-warning"
        >
          <Icon name="clock" className="mt-0.5 size-4 shrink-0 text-warning-strong" />
          <span>
            Có <strong>{pendingCount}</strong> tệp đang chờ kiểm tra an toàn. Tệp chỉ tải xuống được
            và đạt điều kiện nộp bài sau khi máy chủ xác nhận <strong>An toàn</strong>.
          </span>
        </div>
      )}

      {files.length === 0 ? (
        <div
          data-testid="files-empty-state"
          className="rounded-md border border-border bg-surface-page px-4 py-6 text-center text-sm text-muted"
        >
          <p className="font-medium text-text">Chưa có tệp đính kèm nào trong hồ sơ này</p>
          <p className="mt-1">
            Bạn có thể tải lên tệp {SUBMISSION_ALLOWED_FILE_FORMATS_LABEL} ở trên hoặc đính kèm tài
            liệu qua đường dẫn HTTPS công khai ở Phần 3.
          </p>
        </div>
      ) : (
        <ul
          aria-label="Danh sách tệp dự thi đã tải lên"
          data-testid="submission-files-list"
          className="divide-y divide-border rounded-md border border-border bg-surface"
        >
          {files.map((file) => {
            const scanInfo = describeFileScanStatus(file.scanStatus);
            const actionState = getFileActionState(file, editable);
            const isDownloading = downloadingFileIds.has(file.id);
            const isDeleting = deletingFileId === file.id;
            const fileError = fileActionErrors[file.id];
            const typeLabel = formatFileTypeLabel(file.mimeType, file.originalName);

            return (
              <li
                key={file.id}
                data-testid={`submission-file-item-${file.id}`}
                className="space-y-2.5 px-4 py-3.5 text-sm"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <span className="mt-0.5 shrink-0">
                      <FileGlyph />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p
                        title={file.originalName}
                        className="font-medium text-text break-words [overflow-wrap:anywhere]"
                      >
                        {file.originalName}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                        <span className="rounded-sm bg-surface-sunken px-1.5 py-0.5 font-medium text-text">
                          {typeLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatFileSize(file.sizeBytes)}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          data-testid={`submission-file-status-${file.id}`}
                          className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium ${SCAN_TONE_CLASSES[scanInfo.tone]}`}
                        >
                          <Icon name={scanInfo.icon} className="size-3.5 shrink-0" />
                          <span>{scanInfo.label}</span>
                        </span>
                      </div>
                      {file.scanStatus !== "CLEAN" && (
                        <p className="text-xs leading-relaxed text-muted">{scanInfo.description}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pl-6 sm:shrink-0 sm:pl-0">
                    {actionState.canDownload && (
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={isDownloading}
                        disabledReason={isDeleting ? "Đang xóa tệp" : undefined}
                        aria-label={`Tải xuống ${file.originalName}`}
                        onClick={() => {
                          void onDownloadFile(file);
                        }}
                      >
                        {!isDownloading && <DownloadGlyph />}
                        <span>{isDownloading ? "Đang tải…" : "Tải xuống"}</span>
                      </Button>
                    )}

                    {actionState.canDelete && (
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={isDeleting}
                        disabledReason={
                          deletingFileId !== null && deletingFileId !== file.id
                            ? "Đang xóa tệp khác"
                            : undefined
                        }
                        aria-label={`Xóa ${file.originalName}`}
                        className="border-danger/60 text-danger hover:border-danger hover:bg-danger-subtle hover:text-danger"
                        onClick={() => setConfirmDeleteFile(file)}
                      >
                        {!isDeleting && <TrashGlyph />}
                        <span>Xóa</span>
                      </Button>
                    )}
                  </div>
                </div>

                {fileError && (
                  <ErrorAlert
                    blocking={false}
                    title={`Không thể thao tác với tệp "${file.originalName}"`}
                    message={fileError.message}
                    hint={fileError.hint}
                    correlationId={fileError.correlationId}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={confirmDeleteFile !== null}
        onClose={() => {
          if (deletingFileId === null) setConfirmDeleteFile(null);
        }}
        onConfirm={() => {
          void handleConfirmDelete();
        }}
        title="Xóa tệp đính kèm?"
        description="Tệp sẽ bị xóa khỏi hồ sơ dự thi và kho lưu trữ nếu chưa thuộc phiên bản nộp chính thức nào. Nếu tệp đang nằm trong một bản đã nộp chính thức, máy chủ sẽ giữ lại tệp và thông báo từ chối."
        confirmLabel="Xóa tệp đính kèm"
        irreversible={true}
        confirmVariant="danger"
        loading={deletingFileId !== null}
      >
        {confirmDeleteFile && (
          <div className="rounded-md border border-border bg-surface-page p-3 text-sm text-text">
            <p className="font-medium break-words [overflow-wrap:anywhere]">
              {confirmDeleteFile.originalName}
            </p>
            <p className="mt-1 text-xs text-muted">
              {formatFileTypeLabel(confirmDeleteFile.mimeType, confirmDeleteFile.originalName)} ·{" "}
              {formatFileSize(confirmDeleteFile.sizeBytes)}
            </p>
          </div>
        )}
      </ConfirmDialog>
    </section>
  );
}
