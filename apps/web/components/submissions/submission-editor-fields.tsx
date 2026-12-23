"use client";
// Vùng soạn thảo hồ sơ dự thi theo từng phần nội dung và đường dẫn HTTPS công khai (SC-10, U07, QT7).
// Hiển thị khóa trường theo thời gian thực (API-30/31), trạng thái kiểm tra liên kết và bảo toàn mọi khóa bổ sung.
import type { ReactNode } from "react";

import { Icon } from "@/components/ui";
import type {
  ActiveFieldLockItem,
  SubmissionFileItem,
  SubmissionLinkItem,
} from "@/lib/submissions/api-client";
import {
  LINK_CHECK_STATUS_LABELS,
  SUBMISSION_LINK_FIELDS,
  SUBMISSION_TEXT_FIELDS,
  formatVietnamTimeShort,
  isForeignLock,
  listExtraFieldKeys,
  listExtraLinkKeys,
  type DraftEditorContent,
} from "@/lib/submissions/workspace-model";

import { SubmissionFilesSection, type FileUiError } from "./submission-files-section";

export interface SubmissionEditorFieldsProps {
  readonly content: DraftEditorContent;
  readonly serverLinks: readonly SubmissionLinkItem[];
  readonly files: readonly SubmissionFileItem[];
  readonly fieldLocks: readonly ActiveFieldLockItem[];
  readonly currentUserId: string;
  readonly activeOwnLockField: string | null;
  readonly linkErrors: Readonly<Record<string, string>>;
  readonly editable: boolean;
  readonly filesEditable?: boolean;
  readonly filesEditabilityReason?: string | null;
  readonly lockNotice: string | null;
  readonly fileState?: {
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
  };
  readonly onFieldChange: (fieldKey: string, value: string) => void;
  readonly onLinkChange: (fieldKey: string, value: string) => void;
  readonly onFieldFocus: (fieldKey: string) => void;
  readonly onFieldBlur: (fieldKey: string) => void;
  readonly onUploadFile?: (file: File) => Promise<void>;
  readonly onFileValidationError?: (error: FileUiError) => void;
  readonly onClearFileUploadFeedback?: () => void;
  readonly onRefreshFiles?: () => Promise<void>;
  readonly onDownloadFile?: (file: SubmissionFileItem) => Promise<void>;
  readonly onDeleteFile?: (file: SubmissionFileItem) => Promise<boolean>;
}

const LINK_TONE_CLASSES: Record<"muted" | "success" | "warning" | "danger", string> = {
  muted: "bg-surface-sunken text-muted",
  success: "bg-success-subtle text-success",
  warning: "bg-warning-subtle text-warning",
  danger: "bg-danger-subtle text-danger",
};

const LINK_TONE_ICONS: Record<
  "muted" | "success" | "warning" | "danger",
  "clock" | "check" | "alert" | "x"
> = {
  muted: "clock",
  success: "check",
  warning: "alert",
  danger: "x",
};

function FieldLockBadge({
  foreignLock,
  isOwnLock,
}: {
  readonly foreignLock: ActiveFieldLockItem | undefined;
  readonly isOwnLock: boolean;
}) {
  if (foreignLock !== undefined) {
    const expiresLabel = formatVietnamTimeShort(foreignLock.expiresAt);
    return (
      <span
        data-testid={`field-lock-badge-${foreignLock.fieldKey}`}
        className="inline-flex items-center gap-1.5 rounded-sm bg-warning-subtle px-2 py-0.5 text-xs font-medium text-warning"
      >
        <Icon name="lock" className="size-3.5 text-warning-strong" />
        <span>
          Đang được {foreignLock.lockedBy} chỉnh sửa
          {expiresLabel ? ` (đến ${expiresLabel})` : ""}
        </span>
      </span>
    );
  }
  if (isOwnLock) {
    return (
      <span
        data-testid="field-lock-own-badge"
        className="inline-flex items-center gap-1 rounded-sm bg-primary-subtle px-2 py-0.5 text-xs font-medium text-primary-hover"
      >
        <Icon name="lock" className="size-3.5 text-primary" />
        <span>Bạn đang giữ khóa sửa</span>
      </span>
    );
  }
  return null;
}

function EditorFieldShell({
  id,
  label,
  hint,
  foreignLock,
  isOwnLock,
  error,
  footerRight,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly foreignLock: ActiveFieldLockItem | undefined;
  readonly isOwnLock: boolean;
  readonly error?: string;
  readonly footerRight?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-semibold text-text">
          {label}
        </label>
        <FieldLockBadge foreignLock={foreignLock} isOwnLock={isOwnLock} />
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {children}
      <div className="flex flex-wrap items-start justify-between gap-2">
        {error ? (
          <p id={`${id}-error`} role="alert" className="flex items-start gap-1 text-sm text-danger">
            <Icon name="alert" className="mt-0.5 size-4" />
            <span>{error}</span>
          </p>
        ) : foreignLock ? (
          <p id={`${id}-lock-hint`} className="text-xs text-warning">
            Trường đang tạm chỉ đọc để tránh ghi đè chéo. Bạn vẫn chỉnh sửa bình thường các mục
            khác.
          </p>
        ) : (
          <span />
        )}
        {footerRight}
      </div>
    </div>
  );
}

export function SubmissionEditorFields({
  content,
  serverLinks,
  files,
  fieldLocks,
  currentUserId,
  activeOwnLockField,
  linkErrors,
  editable,
  filesEditable = editable,
  filesEditabilityReason = null,
  lockNotice,
  fileState,
  onFieldChange,
  onLinkChange,
  onFieldFocus,
  onFieldBlur,
  onUploadFile,
  onFileValidationError,
  onClearFileUploadFeedback,
  onRefreshFiles,
  onDownloadFile,
  onDeleteFile,
}: SubmissionEditorFieldsProps) {
  const lockByKey = new Map(fieldLocks.map((lock) => [lock.fieldKey, lock]));
  const linkMetaByKey = new Map(serverLinks.map((link) => [link.fieldKey, link]));

  const overviewFields = SUBMISSION_TEXT_FIELDS.filter((field) => field.section === "overview");
  const detailFields = SUBMISSION_TEXT_FIELDS.filter((field) => field.section === "detail");
  const extraFieldKeys = listExtraFieldKeys(content.fields);
  const extraLinkKeys = listExtraLinkKeys(content.linkValues);

  function renderTextField(field: {
    readonly key: string;
    readonly label: string;
    readonly hint?: string;
    readonly placeholder?: string;
    readonly multiline: boolean;
    readonly rows?: number;
    readonly maxLength: number;
  }) {
    const id = `submission-field-${field.key}`;
    const value = content.fields[field.key] ?? "";
    const lock = lockByKey.get(field.key);
    const foreignLock = isForeignLock(lock, currentUserId) ? lock : undefined;
    const isOwnLock = editable && activeOwnLockField === field.key && foreignLock === undefined;
    const isReadOnly = !editable || foreignLock !== undefined;

    const describedBy = [
      field.hint ? `${id}-hint` : undefined,
      foreignLock ? `${id}-lock-hint` : undefined,
      `${id}-counter`,
    ]
      .filter(Boolean)
      .join(" ");

    const baseControlClasses = [
      "w-full rounded-md border px-3.5 py-2.5 text-base leading-relaxed text-text transition-colors",
      "placeholder:text-muted",
      foreignLock
        ? "cursor-not-allowed border-warning-strong/60 bg-surface-sunken text-muted"
        : !editable
          ? "cursor-default border-border bg-surface-sunken text-text"
          : isOwnLock
            ? "border-primary bg-surface"
            : "border-border-control bg-surface hover:border-primary focus:border-primary",
    ].join(" ");

    return (
      <EditorFieldShell
        key={field.key}
        id={id}
        label={field.label}
        hint={field.hint}
        foreignLock={foreignLock}
        isOwnLock={isOwnLock}
        footerRight={
          <p id={`${id}-counter`} className="shrink-0 text-xs text-muted tabular-nums">
            {value.length.toLocaleString("vi-VN")}/{field.maxLength.toLocaleString("vi-VN")} ký tự
          </p>
        }
      >
        {field.multiline ? (
          <textarea
            id={id}
            name={field.key}
            rows={field.rows ?? 5}
            value={value}
            maxLength={field.maxLength}
            readOnly={isReadOnly}
            aria-readonly={isReadOnly || undefined}
            aria-describedby={describedBy}
            placeholder={editable ? field.placeholder : undefined}
            onFocus={() => onFieldFocus(field.key)}
            onBlur={() => onFieldBlur(field.key)}
            onChange={(event) => {
              if (!isReadOnly) onFieldChange(field.key, event.target.value);
            }}
            className={`${baseControlClasses} resize-y`}
          />
        ) : (
          <input
            id={id}
            name={field.key}
            type="text"
            value={value}
            maxLength={field.maxLength}
            readOnly={isReadOnly}
            aria-readonly={isReadOnly || undefined}
            aria-describedby={describedBy}
            placeholder={editable ? field.placeholder : undefined}
            onFocus={() => onFieldFocus(field.key)}
            onBlur={() => onFieldBlur(field.key)}
            onChange={(event) => {
              if (!isReadOnly) onFieldChange(field.key, event.target.value);
            }}
            className={`${baseControlClasses} min-h-touch`}
          />
        )}
      </EditorFieldShell>
    );
  }

  function renderLinkField(field: {
    readonly key: string;
    readonly label: string;
    readonly hint?: string;
    readonly placeholder?: string;
  }) {
    const id = `submission-link-${field.key}`;
    const value = content.linkValues[field.key] ?? "";
    const error = linkErrors[field.key];
    const serverMeta = linkMetaByKey.get(field.key);
    const lock = lockByKey.get(field.key);
    const foreignLock = isForeignLock(lock, currentUserId) ? lock : undefined;
    const isOwnLock = editable && activeOwnLockField === field.key && foreignLock === undefined;
    const isReadOnly = !editable || foreignLock !== undefined;

    const statusInfo =
      serverMeta !== undefined && serverMeta.url === value.trim()
        ? LINK_CHECK_STATUS_LABELS[serverMeta.checkStatus]
        : null;

    const describedBy = [
      field.hint ? `${id}-hint` : undefined,
      error ? `${id}-error` : undefined,
      foreignLock ? `${id}-lock-hint` : undefined,
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <EditorFieldShell
        key={field.key}
        id={id}
        label={field.label}
        hint={field.hint}
        foreignLock={foreignLock}
        isOwnLock={isOwnLock}
        error={error}
        footerRight={
          statusInfo !== null ? (
            <span
              className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium ${LINK_TONE_CLASSES[statusInfo.tone]}`}
            >
              <Icon name={LINK_TONE_ICONS[statusInfo.tone]} className="size-3.5" />
              <span>{statusInfo.label}</span>
            </span>
          ) : null
        }
      >
        <input
          id={id}
          name={field.key}
          type="url"
          inputMode="url"
          spellCheck={false}
          value={value}
          readOnly={isReadOnly}
          aria-readonly={isReadOnly || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          placeholder={editable ? field.placeholder : undefined}
          onFocus={() => onFieldFocus(field.key)}
          onBlur={() => onFieldBlur(field.key)}
          onChange={(event) => {
            if (!isReadOnly) onLinkChange(field.key, event.target.value);
          }}
          className={[
            "min-h-touch w-full rounded-md border px-3.5 text-base text-text transition-colors",
            "placeholder:text-muted",
            error
              ? "border-2 border-danger bg-surface"
              : foreignLock
                ? "cursor-not-allowed border-warning-strong/60 bg-surface-sunken text-muted"
                : !editable
                  ? "cursor-default border-border bg-surface-sunken text-text"
                  : isOwnLock
                    ? "border-primary bg-surface"
                    : "border-border-control bg-surface hover:border-primary focus:border-primary",
          ].join(" ")}
        />
        {serverMeta?.failureReason && serverMeta.url === value.trim() && (
          <p className="text-xs text-danger">Lý do kiểm tra: {serverMeta.failureReason}</p>
        )}
      </EditorFieldShell>
    );
  }

  return (
    <div className="divide-y divide-border rounded-lg border border-border bg-surface shadow-sm">
      {lockNotice && (
        <div
          role="status"
          aria-live="polite"
          data-testid="field-lock-notice"
          className="flex items-start gap-2.5 bg-warning-subtle px-5 py-3 text-sm text-warning sm:px-6"
        >
          <Icon name="lock" className="mt-0.5 size-4 shrink-0 text-warning-strong" />
          <span>{lockNotice}</span>
        </div>
      )}

      <section id="section-submission-overview" className="space-y-5 p-5 sm:p-6">
        <header className="space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Phần 1</p>
          <h2 className="text-lg font-semibold text-text">Thông tin chung về đề tài</h2>
        </header>
        <div className="space-y-5">{overviewFields.map(renderTextField)}</div>
      </section>

      <section id="section-submission-detail" className="space-y-5 p-5 sm:p-6">
        <header className="space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Phần 2</p>
          <h2 className="text-lg font-semibold text-text">Nội dung hồ sơ chi tiết</h2>
        </header>
        <div className="space-y-6">{detailFields.map(renderTextField)}</div>
      </section>

      <section id="section-submission-links" className="space-y-5 p-5 sm:p-6">
        <header className="space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Phần 3</p>
          <h2 className="text-lg font-semibold text-text">Đường dẫn tài liệu công khai</h2>
          <p className="text-sm text-muted">
            Bật chế độ &ldquo;Bất kỳ ai có đường liên kết đều xem được&rdquo; trên Google Drive,
            Docs, Figma hoặc GitHub để kiểm tra tiền nộp không bị chặn.
          </p>
        </header>
        <div className="space-y-5">
          {SUBMISSION_LINK_FIELDS.map(renderLinkField)}
          {extraLinkKeys.map((key) =>
            renderLinkField({
              key,
              label: `Đường dẫn bổ sung (${key})`,
              placeholder: "https://...",
            }),
          )}
        </div>
      </section>

      {extraFieldKeys.length > 0 && (
        <section id="section-submission-extra" className="space-y-5 p-5 sm:p-6">
          <header className="space-y-1">
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">Bổ sung</p>
            <h2 className="text-lg font-semibold text-text">Các mục nội dung khác trong bản lưu</h2>
          </header>
          <div className="space-y-5">
            {extraFieldKeys.map((key) =>
              renderTextField({
                key,
                label: key,
                multiline: true,
                rows: 4,
                maxLength: 20_000,
              }),
            )}
          </div>
        </section>
      )}

      <SubmissionFilesSection
        files={files}
        editable={filesEditable}
        editabilityReason={filesEditabilityReason}
        uploading={fileState?.uploading ?? false}
        uploadingFileName={fileState?.uploadingFileName ?? null}
        refreshing={fileState?.refreshing ?? false}
        downloadingFileIds={fileState?.downloadingFileIds ?? new Set<string>()}
        deletingFileId={fileState?.deletingFileId ?? null}
        uploadError={fileState?.uploadError ?? null}
        uploadSuccessMessage={fileState?.uploadSuccessMessage ?? null}
        refreshError={fileState?.refreshError ?? null}
        fileActionErrors={fileState?.fileActionErrors ?? {}}
        fileActionSuccessMessage={fileState?.fileActionSuccessMessage ?? null}
        onUploadFile={onUploadFile ?? (() => Promise.resolve())}
        onClientValidationError={onFileValidationError ?? (() => undefined)}
        onClearUploadFeedback={onClearFileUploadFeedback ?? (() => undefined)}
        onRefreshFiles={onRefreshFiles ?? (() => Promise.resolve())}
        onDownloadFile={onDownloadFile ?? (() => Promise.resolve())}
        onDeleteFile={onDeleteFile ?? (() => Promise.resolve(false))}
      />
    </div>
  );
}
