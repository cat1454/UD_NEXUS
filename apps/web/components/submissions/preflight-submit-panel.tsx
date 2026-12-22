"use client";
// Bảng danh sách kiểm tra tiền nộp (API-34) và nộp bài chính thức (API-35) (SC-10, U08, QT3, QT8).
// - Hiển thị trạng thái kiểm tra bằng cả biểu tượng và chữ (WCAG 1.4.1), xếp mục chặn nộp lên đầu.
// - Không dùng đồng hồ trình duyệt để chặn cứng nộp bài; máy chủ là nguồn quyết định duy nhất.
import Link from "next/link";
import { useState } from "react";

import { Button, ConfirmDialog, ErrorAlert, Icon } from "@/components/ui";
import type {
  PreflightCheckItem,
  SubmissionFileItem,
  SubmissionPreflightResponse,
  TeamSpaceContextResponse,
} from "@/lib/submissions/api-client";
import {
  describeFileScanStatus,
  findNonCleanFiles,
  resolvePreflightJumpTarget,
  sortPreflightChecks,
} from "@/lib/submissions/workspace-model";
import type { SubmissionStatus } from "@ud-nexus/core";

export interface PreflightSubmitPanelProps {
  readonly team: TeamSpaceContextResponse;
  readonly submissionStatus: SubmissionStatus;
  readonly currentVersion: number;
  readonly submittedVersion: number | null;
  readonly files?: readonly SubmissionFileItem[];
  readonly filesChangedAfterPreflight?: boolean;
  readonly hasUnsavedChanges: boolean;
  readonly isSavingDraft: boolean;
  readonly restoringVersion: number | null;
  readonly hasValidationErrors: boolean;
  readonly preflightResult: SubmissionPreflightResponse | null;
  readonly preflightLoading: boolean;
  readonly preflightError: {
    readonly message: string;
    readonly hint: string;
    readonly correlationId?: string;
  } | null;
  readonly submitLoading: boolean;
  readonly submitError: {
    readonly message: string;
    readonly hint: string;
    readonly correlationId?: string;
  } | null;
  readonly submitSuccessMessage: string | null;
  readonly onRunPreflight: () => Promise<void>;
  readonly onSubmitOfficial: (confirmedVersion: number) => Promise<boolean>;
  readonly onJumpToSection: (sectionId: string) => void;
}

const FILE_CHECK_TONE_CLASSES: Record<"muted" | "success" | "warning" | "danger", string> = {
  muted: "bg-surface-sunken text-muted",
  success: "bg-success-subtle text-success",
  warning: "bg-warning-subtle text-warning",
  danger: "bg-danger-subtle text-danger",
};

function PreflightCheckRow({
  item,
  teamId,
  nonCleanFiles,
  onJumpToSection,
}: {
  readonly item: PreflightCheckItem;
  readonly teamId: string;
  readonly nonCleanFiles: readonly SubmissionFileItem[];
  readonly onJumpToSection: (sectionId: string) => void;
}) {
  const isBlockingFailure = !item.ok && item.severity === "BLOCKING";
  const isWarning = !item.ok && item.severity === "WARNING";
  const target = !item.ok ? resolvePreflightJumpTarget(item.key, teamId) : null;
  const showNonCleanFiles = item.key === "FILE_FORMAT" && !item.ok && nonCleanFiles.length > 0;

  const toneClasses = isBlockingFailure
    ? "border-danger/40 bg-danger-subtle"
    : isWarning
      ? "border-warning-strong/50 bg-warning-subtle"
      : "border-border bg-surface";

  const statusText = isBlockingFailure
    ? "Chưa đạt (chặn nộp)"
    : isWarning
      ? "Cảnh báo (không chặn nộp)"
      : "Đạt yêu cầu";

  const statusTextColor = isBlockingFailure
    ? "text-danger"
    : isWarning
      ? "text-warning"
      : "text-success";

  return (
    <li className={`flex flex-col gap-1.5 rounded-md border p-3 text-sm ${toneClasses}`}>
      <div className="flex items-start gap-2">
        <Icon
          name={isBlockingFailure ? "x" : isWarning ? "alert" : "check"}
          className={`mt-0.5 size-4 shrink-0 ${statusTextColor}`}
        />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className={`text-xs font-semibold ${statusTextColor}`}>{statusText}</p>
          <p className="font-medium text-text">{item.message}</p>
          {item.hint && <p className="text-xs text-muted">{item.hint}</p>}
          {showNonCleanFiles && (
            <ul
              data-testid="preflight-non-clean-files"
              aria-label="Các tệp chưa đạt điều kiện nộp bài"
              className="mt-2 divide-y divide-border rounded-md border border-danger/25 bg-surface px-2.5 py-1"
            >
              {nonCleanFiles.map((file) => {
                const scanInfo = describeFileScanStatus(file.scanStatus);
                return (
                  <li key={file.id} className="flex flex-col items-start gap-1 py-1.5 text-xs">
                    <span className="min-w-0 font-medium text-text break-words [overflow-wrap:anywhere]">
                      {file.originalName}
                    </span>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 font-medium ${FILE_CHECK_TONE_CLASSES[scanInfo.tone]}`}
                    >
                      <Icon name={scanInfo.icon} className="size-3 shrink-0" />
                      <span>{scanInfo.label}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {target !== null && (
        <div className="pl-6">
          {target.href ? (
            <Link
              href={{ pathname: target.href }}
              className="inline-flex min-h-touch items-center gap-1 text-xs font-semibold text-primary underline underline-offset-2 hover:text-primary-hover md:min-h-target"
            >
              <span>{target.label}</span>
              <Icon name="arrow-right" className="size-3.5" />
            </Link>
          ) : target.sectionId ? (
            <button
              type="button"
              onClick={() => onJumpToSection(target.sectionId!)}
              className="inline-flex min-h-touch items-center gap-1 text-xs font-semibold text-primary underline underline-offset-2 hover:text-primary-hover md:min-h-target"
            >
              <span>{target.label}</span>
              <Icon name="arrow-right" className="size-3.5" />
            </button>
          ) : null}
        </div>
      )}
    </li>
  );
}

export function PreflightSubmitPanel({
  team,
  submissionStatus,
  currentVersion,
  submittedVersion,
  files = [],
  filesChangedAfterPreflight = false,
  hasUnsavedChanges,
  isSavingDraft,
  restoringVersion,
  hasValidationErrors,
  preflightResult,
  preflightLoading,
  preflightError,
  submitLoading,
  submitError,
  submitSuccessMessage,
  onRunPreflight,
  onSubmitOfficial,
  onJumpToSection,
}: PreflightSubmitPanelProps) {
  const [confirmedVersion, setConfirmedVersion] = useState<number | null>(null);

  const isLeader = team.myRole === "LEADER";
  const isResubmit = submissionStatus === "SUBMITTED";
  const requiresInterSchool = team.competition.minUniversities > 1;
  const sortedChecks = preflightResult
    ? sortPreflightChecks(
        requiresInterSchool
          ? preflightResult.checks
          : preflightResult.checks.filter((c) => c.key !== "INTER_SCHOOL"),
      )
    : [];
  const blockingCount = sortedChecks.filter((c) => !c.ok && c.severity === "BLOCKING").length;
  const warningCount = sortedChecks.filter((c) => !c.ok && c.severity === "WARNING").length;
  const nonCleanFiles = findNonCleanFiles(files);
  const isPreflightStale =
    preflightResult !== null &&
    (hasUnsavedChanges ||
      preflightResult.checkedVersion !== currentVersion ||
      filesChangedAfterPreflight);

  function resolveSubmitDisabledReason(): string | undefined {
    if (!isLeader) {
      return "Chỉ Trưởng nhóm mới có quyền nộp bài chính thức.";
    }
    if (team.status === "WITHDRAWN") {
      return "Đội đã rút khỏi cuộc thi nên không thể nộp bài.";
    }
    if (submissionStatus === "UNDER_REVIEW") {
      return "Hồ sơ đang trong giai đoạn xét duyệt/chấm điểm.";
    }
    if (submissionStatus === "LINK_FIX_REQUIRED") {
      return "Hồ sơ đang trong giai đoạn sửa đường dẫn lỗi.";
    }
    if (restoringVersion !== null) {
      return "Đang khôi phục phiên bản, vui lòng chờ hoàn tất.";
    }
    if (isSavingDraft) {
      return "Đang lưu bản nháp, vui lòng chờ hoàn tất trước khi nộp.";
    }
    if (hasValidationErrors) {
      return "Hãy sửa đường dẫn chưa đúng định dạng https:// trước khi nộp.";
    }
    if (hasUnsavedChanges) {
      return "Lưu thay đổi hiện tại trước khi xác nhận nộp bài chính thức.";
    }
    if (isPreflightStale) {
      return filesChangedAfterPreflight
        ? `Tệp đính kèm đã thay đổi sau lần kiểm tra bản #${preflightResult.checkedVersion}; chạy lại kiểm tra tiền nộp trước khi nộp.`
        : `Nội dung đã thay đổi sau lần kiểm tra bản #${preflightResult.checkedVersion}; chạy lại kiểm tra tiền nộp trước khi nộp.`;
    }
    if (preflightResult !== null && !preflightResult.passed) {
      return `Còn ${blockingCount} mục chưa đạt yêu cầu tiền nộp.`;
    }
    return undefined;
  }

  const submitDisabledReason = resolveSubmitDisabledReason();

  async function handleConfirmSubmit() {
    if (confirmedVersion === null) return;
    await onSubmitOfficial(confirmedVersion);
    setConfirmedVersion(null);
  }

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-border bg-surface-page p-3.5 text-sm">
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">
          Điều kiện đội hiện tại
        </p>
        <div className="mt-2 flex items-start gap-2">
          <Icon
            name={team.eligibility.eligible ? "check" : "alert"}
            className={`mt-0.5 size-4 shrink-0 ${
              team.eligibility.eligible ? "text-success" : "text-warning-strong"
            }`}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-medium text-text">
              {team.eligibility.eligible
                ? requiresInterSchool
                  ? "Đội đã đủ quy mô và điều kiện liên trường"
                  : "Đội đã đủ quy mô dự thi"
                : "Đội chưa đủ điều kiện dự thi"}
            </p>
            <p className="text-xs text-muted">
              {team.eligibility.memberCount}/{team.competition.minTeamSize}–
              {team.competition.maxTeamSize} thành viên
              {requiresInterSchool
                ? ` · ${team.eligibility.universityCount}/${team.competition.minUniversities} trường thành viên.`
                : "."}
            </p>
            {!team.eligibility.eligible && (
              <Link
                href={{ pathname: `/teams/${team.teamId}` }}
                className="inline-flex min-h-touch items-center gap-1 text-xs font-semibold text-primary underline underline-offset-2 hover:text-primary-hover md:min-h-target"
              >
                <span>Bổ sung thành viên tại Không gian đội</span>
                <Icon name="arrow-right" className="size-3.5" />
              </Link>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-text">Danh sách kiểm tra tiền nộp</h3>
          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            loading={preflightLoading}
            disabledReason={
              restoringVersion !== null
                ? "Đang khôi phục phiên bản"
                : isSavingDraft
                  ? "Đang lưu bản nháp"
                  : hasValidationErrors
                    ? "Sửa đường dẫn lỗi trước"
                    : undefined
            }
            onClick={() => {
              void onRunPreflight();
            }}
          >
            Chạy kiểm tra tiền nộp
          </Button>
        </div>

        {preflightError !== null ? (
          <ErrorAlert
            title="Không chạy được kiểm tra tiền nộp"
            message={preflightError.message}
            hint={preflightError.hint}
            correlationId={preflightError.correlationId}
            onRetry={() => {
              void onRunPreflight();
            }}
          />
        ) : preflightResult !== null ? (
          <div className="space-y-2.5" data-testid="preflight-results">
            {isPreflightStale && (
              <div
                role="status"
                data-testid="preflight-stale-notice"
                className="flex items-start gap-2 rounded-md border border-warning-strong/50 bg-warning-subtle px-3 py-2 text-xs text-warning"
              >
                <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning-strong" />
                <span>
                  Kết quả kiểm tra bên dưới áp dụng cho phiên bản{" "}
                  <strong className="font-mono">#{preflightResult.checkedVersion}</strong>.{" "}
                  {filesChangedAfterPreflight
                    ? "Danh sách hoặc trạng thái tệp đính kèm đã thay đổi"
                    : "Bản nháp hiện tại đã thay đổi"}{" "}
                  — hãy chạy lại kiểm tra tiền nộp trước khi nộp chính thức.
                </span>
              </div>
            )}

            <div
              role="status"
              aria-live="polite"
              className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium ${
                preflightResult.passed
                  ? "border-success/40 bg-success-subtle text-success"
                  : "border-danger/40 bg-danger-subtle text-danger"
              }`}
            >
              <Icon name={preflightResult.passed ? "check" : "x"} className="size-4 shrink-0" />
              <span>
                {preflightResult.passed
                  ? warningCount > 0
                    ? `Đủ điều kiện nộp bản #${preflightResult.checkedVersion} (${warningCount} cảnh báo cần lưu ý)`
                    : `Tất cả điều kiện tiền nộp đã đạt (bản #${preflightResult.checkedVersion})`
                  : `Chưa đủ điều kiện nộp (${blockingCount} mục chặn nộp)`}
              </span>
            </div>

            <ul className="space-y-2" aria-label="Kết quả kiểm tra tiền nộp">
              {sortedChecks.map((item) => (
                <PreflightCheckRow
                  key={`${item.key}-${item.message}`}
                  item={item}
                  teamId={team.teamId}
                  nonCleanFiles={nonCleanFiles}
                  onJumpToSection={onJumpToSection}
                />
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-xs leading-relaxed text-muted">
            Bấm &ldquo;Chạy kiểm tra tiền nộp&rdquo; để máy chủ xác minh quy mô đội,{" "}
            {requiresInterSchool ? "điều kiện liên trường, " : ""}tệp đính kèm và quyền truy cập
            công khai của các đường dẫn trước khi nộp chính thức.
          </p>
        )}
      </div>

      <div className="space-y-3 border-t border-border pt-4">
        {submitSuccessMessage && (
          <div
            role="status"
            aria-live="polite"
            data-testid="submit-success-banner"
            className="flex items-start gap-2 rounded-md border border-success/40 bg-success-subtle p-3 text-sm text-success"
          >
            <Icon name="check" className="mt-0.5 size-4 shrink-0" />
            <span>{submitSuccessMessage}</span>
          </div>
        )}

        {submitError !== null ? (
          <ErrorAlert
            title="Chưa thể nộp bài chính thức"
            message={submitError.message}
            hint={submitError.hint}
            correlationId={submitError.correlationId}
          />
        ) : null}

        <Button
          variant="cta"
          size="md"
          className="w-full"
          loading={submitLoading}
          disabledReason={submitDisabledReason}
          onClick={() => setConfirmedVersion(preflightResult?.checkedVersion ?? currentVersion)}
        >
          {isResubmit ? "Nộp lại bản mới nhất" : "Nộp bài chính thức"}
        </Button>

        {submittedVersion !== null && currentVersion > submittedVersion && (
          <p className="text-xs leading-relaxed text-muted">
            Bản đã nộp chính thức hiện là <strong className="text-text">#{submittedVersion}</strong>
            . Bản nháp mới hơn (<strong className="text-text">#{currentVersion}</strong>) chỉ thay
            thế bản chính thức khi Trưởng nhóm bấm nộp lại trước hạn.
          </p>
        )}
      </div>

      <ConfirmDialog
        open={confirmedVersion !== null}
        onClose={() => setConfirmedVersion(null)}
        onConfirm={() => {
          void handleConfirmSubmit();
        }}
        title={isResubmit ? "Xác nhận nộp lại hồ sơ chính thức?" : "Xác nhận nộp hồ sơ chính thức?"}
        description={
          isResubmit
            ? "Bản nháp mà bạn vừa xem sẽ được chốt làm phiên bản nộp chính thức mới nhất của đội theo giờ máy chủ. Nếu có thành viên vừa lưu bản mới hơn, máy chủ sẽ báo xung đột để tránh nộp nhầm."
            : "Phiên bản bản nháp mà bạn vừa xem sẽ được ghi nhận nộp chính thức theo giờ máy chủ. Trước khi hết hạn vòng thi, Trưởng nhóm vẫn có thể chỉnh sửa và nộp lại bản mới hơn."
        }
        confirmLabel={isResubmit ? "Nộp lại hồ sơ chính thức" : "Nộp hồ sơ chính thức"}
        confirmVariant="cta"
        loading={submitLoading}
      >
        <div className="rounded-md border border-border bg-surface-page p-3 text-sm text-text">
          <p>
            <span className="text-muted">Đội thi:</span>{" "}
            <strong className="font-semibold">{team.name}</strong>
          </p>
          <p className="mt-1">
            <span className="text-muted">Phiên bản xác nhận nộp:</span>{" "}
            <strong className="font-mono font-semibold">
              #{confirmedVersion ?? currentVersion}
            </strong>
          </p>
        </div>
      </ConfirmDialog>
    </div>
  );
}
