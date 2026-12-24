"use client";
// Hộp thoại Thêm / Sửa đồ án học phần PBL (SC-06, API-09, API-10).
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import { TextField } from "@/components/ui/text-field";
import { useFocusInvalid } from "@/components/ui/use-focus-invalid";
import { DiscardChangesDialog, UnsavedChangesGuard } from "@/components/ui/unsaved-changes";
import {
  createPblProject,
  ProfileApiError,
  updatePblProject,
  type PblProjectItem,
} from "@/lib/me/profile-api-client";

export interface PblProjectDialogProps {
  readonly open: boolean;
  readonly project: PblProjectItem | null;
  readonly onClose: () => void;
  readonly onSaved: (project: PblProjectItem, mode: "create" | "edit") => void;
  readonly onSuspended?: (error: ProfileApiError) => void;
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function PblProjectDialog({
  open,
  project,
  onClose,
  onSaved,
  onSuspended,
}: PblProjectDialogProps) {
  const isEdit = project !== null;
  const formKey = open ? (project?.projectId ?? "new") : "closed";
  const [submitting, setSubmitting] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [isDiscardOpen, setIsDiscardOpen] = useState(false);

  function close() {
    setIsDirty(false);
    setIsDiscardOpen(false);
    onClose();
  }
  const requestClose = () => (isDirty ? setIsDiscardOpen(true) : close());

  return (
    <>
      <Dialog
        open={open}
        onClose={requestClose}
        closeDisabled={submitting}
        title={isEdit ? "Cập nhật đồ án học phần (PBL)" : "Thêm đồ án học phần (PBL)"}
        description="Thông tin đồ án giúp giảng viên và đồng đội hiểu kinh nghiệm thực tế của bạn."
      >
        {open && (
          <PblProjectForm
            key={formKey}
            project={project}
            onClose={requestClose}
            onEdit={() => setIsDirty(true)}
            onSaved={(saved, mode) => {
              onSaved(saved, mode);
              close();
            }}
            onSuspended={onSuspended}
            onSubmittingChange={setSubmitting}
          />
        )}
      </Dialog>
      <DiscardChangesDialog
        open={isDiscardOpen}
        onStay={() => setIsDiscardOpen(false)}
        onDiscard={close}
      />
      <UnsavedChangesGuard when={open && isDirty} />
    </>
  );
}

function PblProjectForm({
  project,
  onClose,
  onSaved,
  onSuspended,
  onSubmittingChange,
  onEdit,
}: Omit<PblProjectDialogProps, "open"> & {
  readonly onSubmittingChange: (submitting: boolean) => void;
  readonly onEdit: () => void;
}) {
  const isEdit = project !== null;
  const summaryId = useId();
  const summaryCounterId = `${summaryId}-counter`;
  const summaryErrorId = `${summaryId}-error`;
  const isPublicId = useId();

  const [title, setTitle] = useState(project?.title ?? "");
  const [course, setCourse] = useState(project?.course ?? "");
  const [semester, setSemester] = useState(project?.semester ?? "");
  const [year, setYear] = useState(
    project?.year !== null && project?.year !== undefined ? String(project.year) : "",
  );
  const [summary, setSummary] = useState(project?.summary ?? "");
  const [linkUrl, setLinkUrl] = useState(project?.linkUrl ?? "");
  const [isPublic, setIsPublic] = useState(project?.isPublic ?? false);

  const [titleError, setTitleError] = useState<string | undefined>();
  const [yearError, setYearError] = useState<string | undefined>();
  const [summaryError, setSummaryError] = useState<string | undefined>();
  const [linkError, setLinkError] = useState<string | undefined>();
  const [serverError, setServerError] = useState<ProfileApiError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function validate(): boolean {
    let valid = true;
    const trimmedTitle = title.trim();
    if (trimmedTitle.length === 0) {
      setTitleError("Vui lòng nhập tên đồ án.");
      valid = false;
    } else if (trimmedTitle.length > 255) {
      setTitleError("Tên đồ án tối đa 255 ký tự.");
      valid = false;
    } else {
      setTitleError(undefined);
    }

    const trimmedYear = year.trim();
    if (trimmedYear !== "") {
      const parsedYear = Number(trimmedYear);
      if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
        setYearError("Năm học phải là số nguyên từ 2000 đến 2100.");
        valid = false;
      } else {
        setYearError(undefined);
      }
    } else {
      setYearError(undefined);
    }

    if (summary.trim().length > 500) {
      setSummaryError("Tóm tắt tối đa 500 ký tự.");
      valid = false;
    } else {
      setSummaryError(undefined);
    }

    const trimmedLink = linkUrl.trim();
    if (trimmedLink !== "" && !isValidHttpUrl(trimmedLink)) {
      setLinkError("Đường dẫn phải bắt đầu bằng http:// hoặc https://.");
      valid = false;
    } else {
      setLinkError(undefined);
    }

    return valid;
  }

  const { formRef, focusInvalid } = useFocusInvalid();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    if (!validate()) {
      focusInvalid();
      return;
    }

    setSubmitting(true);
    onSubmittingChange(true);
    setServerError(null);

    const trimmedYear = year.trim();
    const payload = {
      title: title.trim(),
      course: course.trim() === "" ? null : course.trim(),
      semester: semester.trim() === "" ? null : semester.trim(),
      year: trimmedYear === "" ? null : Number(trimmedYear),
      summary: summary.trim() === "" ? null : summary.trim(),
      linkUrl: linkUrl.trim() === "" ? null : linkUrl.trim(),
      isPublic,
    };

    try {
      const saved = isEdit
        ? await updatePblProject(project.projectId, payload)
        : await createPblProject(payload);
      onSaved(saved, isEdit ? "edit" : "create");
    } catch (error) {
      if (error instanceof ProfileApiError) {
        setServerError(error);
        if (error.errorCode === "ACCOUNT_SUSPENDED") {
          onSuspended?.(error);
        }
      } else {
        setServerError(
          new ProfileApiError({
            status: 500,
            errorCode: "INTERNAL_ERROR",
            message: "Không thể lưu đồ án lúc này.",
            hint: "Vui lòng thử lại.",
          }),
        );
      }
    } finally {
      setSubmitting(false);
      onSubmittingChange(false);
    }
  }

  return (
    <form
      ref={formRef}
      id="pbl-project-form"
      onSubmit={(event) => void handleSubmit(event)}
      onChange={onEdit}
      className="flex flex-col gap-4"
      noValidate
    >
      {serverError !== null && (
        <ErrorAlert
          message={serverError.message}
          hint={serverError.hint}
          correlationId={serverError.correlationId}
        />
      )}

      <TextField
        label="Tên đồ án"
        required
        maxLength={255}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        error={titleError}
        placeholder="Ví dụ: Hệ thống gợi ý lịch học thông minh"
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Môn học"
          maxLength={150}
          value={course}
          onChange={(event) => setCourse(event.target.value)}
          placeholder="Ví dụ: PBL4 — Công nghệ phần mềm"
        />
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label="Học kỳ"
            maxLength={50}
            value={semester}
            onChange={(event) => setSemester(event.target.value)}
            placeholder="HK1"
          />
          <TextField
            label="Năm"
            type="number"
            inputMode="numeric"
            min={2000}
            max={2100}
            value={year}
            onChange={(event) => setYear(event.target.value)}
            error={yearError}
            placeholder="2026"
          />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={summaryId} className="font-medium text-text">
          Tóm tắt nội dung
        </label>
        <textarea
          id={summaryId}
          rows={3}
          maxLength={500}
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
          aria-invalid={summaryError ? true : undefined}
          aria-describedby={[summaryError && summaryErrorId, summaryCounterId]
            .filter(Boolean)
            .join(" ")}
          placeholder="Mô tả ngắn gọn bài toán, vai trò của bạn và kết quả đạt được…"
          className="w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base text-text focus:border-primary focus:outline-2 focus:outline-offset-2 focus:outline-focus"
        />
        <div className="flex items-start justify-between gap-2 text-sm">
          {summaryError ? (
            <p id={summaryErrorId} className="text-danger">
              {summaryError}
            </p>
          ) : (
            <span />
          )}
          <span id={summaryCounterId} className="font-mono tabular-nums text-muted">
            {summary.length}/500
          </span>
        </div>
      </div>

      <TextField
        label="Đường dẫn sản phẩm / mã nguồn"
        type="url"
        maxLength={2000}
        value={linkUrl}
        onChange={(event) => setLinkUrl(event.target.value)}
        error={linkError}
        hint="Chỉ nhận đường dẫn bắt đầu bằng http:// hoặc https://."
        placeholder="https://github.com/..."
      />

      <label
        htmlFor={isPublicId}
        className="flex min-h-touch cursor-pointer items-center gap-3 rounded-md border border-border bg-surface-page px-3 py-2"
      >
        <input
          id={isPublicId}
          type="checkbox"
          checked={isPublic}
          onChange={(event) => setIsPublic(event.target.checked)}
          className="size-5 rounded-sm border border-border-control accent-primary"
        />
        <span className="text-sm font-medium text-text">
          Công khai đồ án này trên hồ sơ năng lực
        </span>
      </label>

      <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-4">
        <Button
          variant="secondary"
          onClick={onClose}
          disabledReason={submitting ? "Đang lưu" : undefined}
        >
          Hủy
        </Button>
        <Button type="submit" variant="primary" loading={submitting}>
          {isEdit ? "Lưu thay đổi" : "Thêm đồ án"}
        </Button>
      </div>
    </form>
  );
}
