"use client";
// Bảng danh sách kiểm tra tiền nộp (API-34) và nộp bài chính thức (API-35) (SC-10, U08, QT3, QT8).
// - Hiển thị trạng thái kiểm tra bằng cả biểu tượng và chữ (WCAG 1.4.1), xếp mục chặn nộp lên đầu.
// - Không dùng đồng hồ trình duyệt để chặn cứng nộp bài; máy chủ là nguồn quyết định duy nhất.
// - Khi T-058 chưa merge (API-34/35 chưa khả dụng), thông báo trung thực và không giả lập nộp thành công.
import Link from "next/link";
import { useState } from "react";

import { Button, ConfirmDialog, ErrorAlert, Icon } from "@/components/ui";
import type {
  PreflightCheckItem,
  SubmissionPreflightResponse,
  TeamSpaceContextResponse,
} from "@/lib/submissions/api-client";
import { resolvePreflightJumpTarget, sortPreflightChecks } from "@/lib/submissions/workspace-model";
import type { SubmissionStatus } from "@ud-nexus/core";

export interface PreflightSubmitPanelProps {
  readonly team: TeamSpaceContextResponse;
  readonly submissionStatus: SubmissionStatus;
  readonly currentVersion: number;
  readonly submittedVersion: number | null;
  readonly hasUnsavedChanges: boolean;
  readonly isSavingDraft: boolean;
  readonly hasValidationErrors: boolean;
  readonly preflightResult: SubmissionPreflightResponse | null;
  readonly preflightLoading: boolean;
  readonly preflightError: {
    readonly message: string;
    readonly hint: string;
    readonly correlationId?: string;
    readonly isUnavailable?: boolean;
  } | null;
  readonly submitLoading: boolean;
  readonly submitError: {
    readonly message: string;
    readonly hint: string;
    readonly correlationId?: string;
    readonly isUnavailable?: boolean;
  } | null;
  readonly submitSuccessMessage: string | null;
  readonly onRunPreflight: () => Promise<void>;
  readonly onSubmitOfficial: () => Promise<boolean>;
  readonly onJumpToSection: (sectionId: string) => void;
}

function PreflightCheckRow({
  item,
  teamId,
  onJumpToSection,
}: {
  readonly item: PreflightCheckItem;
  readonly teamId: string;
  readonly onJumpToSection: (sectionId: string) => void;
}) {
  const isBlockingFailure = !item.ok && item.severity === "BLOCKING";
  const isWarning = !item.ok && item.severity === "WARNING";
  const target = !item.ok ? resolvePreflightJumpTarget(item.key, teamId) : null;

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
  hasUnsavedChanges,
  isSavingDraft,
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
  const [confirmOpen, setConfirmOpen] = useState(false);

  const isLeader = team.myRole === "LEADER";
  const isResubmit = submissionStatus === "SUBMITTED";
  const sortedChecks = preflightResult ? sortPreflightChecks(preflightResult.checks) : [];
  const blockingCount = sortedChecks.filter((c) => !c.ok && c.severity === "BLOCKING").length;
  const warningCount = sortedChecks.filter((c) => !c.ok && c.severity === "WARNING").length;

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
    if (hasValidationErrors) {
      return "Hãy sửa đường dẫn chưa đúng định dạng https:// trước khi nộp.";
    }
    if (preflightResult !== null && !preflightResult.passed) {
      return `Còn ${blockingCount} mục chưa đạt yêu cầu tiền nộp.`;
    }
    if (preflightError?.isUnavailable || submitError?.isUnavailable) {
      return "Dịch vụ kiểm tra và nộp bài chính thức ở backend chưa sẵn sàng.";
    }
    return undefined;
  }

  const submitDisabledReason = resolveSubmitDisabledReason();

  async function handleConfirmSubmit() {
    const ok = await onSubmitOfficial();
    if (ok) {
      setConfirmOpen(false);
    }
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
                ? "Đội đã đủ quy mô và điều kiện liên trường"
                : "Đội chưa đủ điều kiện dự thi"}
            </p>
            <p className="text-xs text-muted">
              {team.eligibility.memberCount}/{team.competition.minTeamSize}–
              {team.competition.maxTeamSize} thành viên · {team.eligibility.universityCount}/
              {team.competition.minUniversities} trường thành viên.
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
              isSavingDraft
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

        {preflightError?.isUnavailable ? (
          <div
            role="status"
            data-testid="preflight-unavailable-notice"
            className="flex items-start gap-2.5 rounded-md border border-primary/35 bg-primary-subtle p-3.5 text-sm text-text"
          >
            <Icon name="info" className="mt-0.5 size-4 shrink-0 text-primary" />
            <div className="space-y-1">
              <p className="font-semibold text-primary-hover">
                Dịch vụ kiểm tra tiền nộp &amp; nộp chính thức chưa sẵn sàng trên máy chủ
              </p>
              <p className="text-xs leading-relaxed text-muted">
                Tính năng kiểm tra tiền nộp và nộp bài chính thức đang được hoàn thiện ở phía máy
                chủ. Bạn vẫn tiếp tục soạn thảo, tự lưu, giữ khóa trường và quản lý lịch sử phiên
                bản bình thường — mọi bản nháp đều được bảo toàn.
              </p>
            </div>
          </div>
        ) : preflightError !== null ? (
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
                    ? `Đủ điều kiện nộp bài (${warningCount} cảnh báo cần lưu ý)`
                    : "Tất cả điều kiện tiền nộp đã đạt"
                  : `Chưa đủ điều kiện nộp (${blockingCount} mục chặn nộp)`}
              </span>
            </div>

            <ul className="space-y-2" aria-label="Kết quả kiểm tra tiền nộp">
              {sortedChecks.map((item) => (
                <PreflightCheckRow
                  key={`${item.key}-${item.message}`}
                  item={item}
                  teamId={team.teamId}
                  onJumpToSection={onJumpToSection}
                />
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-xs leading-relaxed text-muted">
            Bấm &ldquo;Chạy kiểm tra tiền nộp&rdquo; để máy chủ xác minh quy mô đội, điều kiện liên
            trường và quyền truy cập công khai của các đường dẫn trước khi nộp chính thức.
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

        {submitError?.isUnavailable ? (
          <div
            role="status"
            data-testid="submit-unavailable-notice"
            className="flex items-start gap-2.5 rounded-md border border-primary/35 bg-primary-subtle p-3 text-xs text-text"
          >
            <Icon name="info" className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>
              Chức năng nộp bài chính thức đang chờ hoàn tất dịch vụ máy chủ. Hồ sơ của bạn chưa
              được nộp chính thức.
            </span>
          </div>
        ) : submitError !== null ? (
          <ErrorAlert
            title="Chưa thể nộp bài chính thức"
            message={submitError.message}
            hint={submitError.hint}
            correlationId={submitError.correlationId}
          />
        ) : null}

        {hasUnsavedChanges && isLeader && submitDisabledReason === undefined && (
          <p className="text-xs text-warning">
            Bạn có thay đổi chưa lưu; hệ thống sẽ tự động lưu bản nháp mới nhất trước khi gửi nộp
            chính thức.
          </p>
        )}

        <Button
          variant="cta"
          size="md"
          className="w-full"
          loading={submitLoading}
          disabledReason={submitDisabledReason}
          onClick={() => setConfirmOpen(true)}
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
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          void handleConfirmSubmit();
        }}
        title={isResubmit ? "Xác nhận nộp lại hồ sơ chính thức?" : "Xác nhận nộp hồ sơ chính thức?"}
        description={
          isResubmit
            ? "Bản nháp hiện tại sẽ được chốt làm phiên bản nộp chính thức mới nhất của đội theo giờ máy chủ. Bạn vẫn có thể cập nhật và nộp lại trước khi hết hạn vòng thi."
            : "Hồ sơ của đội sẽ được ghi nhận nộp chính thức theo giờ máy chủ. Trước khi hết hạn vòng thi, Trưởng nhóm vẫn có thể chỉnh sửa và nộp lại bản mới hơn."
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
            <span className="text-muted">Phiên bản dự kiến:</span>{" "}
            <strong className="font-mono font-semibold">
              {hasUnsavedChanges ? `Lưu mới từ #${currentVersion}` : `#${currentVersion}`}
            </strong>
          </p>
        </div>
      </ConfirmDialog>
    </div>
  );
}
