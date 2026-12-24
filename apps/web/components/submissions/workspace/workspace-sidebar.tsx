// Cột phải của SC-10: hạn nộp, kiểm tra trước khi nộp, nộp bài và lịch sử phiên bản.
import type { Dispatch, SetStateAction } from "react";

import { CountdownTimer } from "@/components/ui";
import type {
  SubmissionDetailResponse,
  TeamSpaceContextResponse,
} from "@/lib/submissions/api-client";
import { formatVietnamDateTime } from "@/lib/submissions/workspace-model";

import { PreflightSubmitPanel } from "../preflight-submit-panel";
import { VersionHistoryPanel } from "../version-history-panel";
import type { RestoreFeedback, UtilityTab, WorkspaceError } from "./types";
import type { PreflightSubmit } from "./use-preflight-submit";
import type { SubmissionVersions } from "./use-submission-versions";

interface WorkspaceSidebarProps {
  readonly team: TeamSpaceContextResponse;
  readonly submission: SubmissionDetailResponse;
  readonly serverNowIso: string;
  readonly activeTab: UtilityTab;
  readonly onTabChange: Dispatch<SetStateAction<UtilityTab>>;
  readonly editable: boolean;
  readonly hasUnsavedChanges: boolean;
  readonly hasValidationErrors: boolean;
  readonly isSavingDraft: boolean;
  readonly preflight: PreflightSubmit;
  readonly preflightError: WorkspaceError | null;
  readonly submitError: WorkspaceError | null;
  readonly submitSuccessMessage: string | null;
  readonly filesChangedAfterPreflight: boolean;
  readonly history: SubmissionVersions;
  readonly restoringVersion: number | null;
  readonly restoreFeedback: RestoreFeedback | null;
  readonly onRestoreVersion: (version: number) => Promise<boolean>;
}

function jumpToSection(sectionId: string): void {
  const element = document.getElementById(sectionId);
  if (element !== null) {
    element.scrollIntoView({ behavior: "smooth", block: "start" });
    const firstControl = element.querySelector<HTMLElement>(
      'input:not([tabindex="-1"]):not([disabled]), textarea:not([disabled]), button:not([disabled])',
    );
    firstControl?.focus();
  }
}

export function WorkspaceSidebar({
  team,
  submission,
  serverNowIso,
  activeTab,
  onTabChange,
  editable,
  hasUnsavedChanges,
  hasValidationErrors,
  isSavingDraft,
  preflight,
  preflightError,
  submitError,
  submitSuccessMessage,
  filesChangedAfterPreflight,
  history,
  restoringVersion,
  restoreFeedback,
  onRestoreVersion,
}: WorkspaceSidebarProps) {
  return (
    <aside
      aria-label="Hạn nộp, kiểm tra trước khi nộp và lịch sử phiên bản"
      className="space-y-4 lg:sticky lg:top-6"
    >
      <CountdownTimer
        deadline={submission.deadlineAt}
        serverTime={serverNowIso}
        label="Hạn nộp vòng thi"
        expiredDescription={`Đã qua mốc ${formatVietnamDateTime(submission.deadlineAt)} theo giờ máy chủ.`}
      />

      <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-sm">
        <div
          role="tablist"
          aria-label="Công cụ hồ sơ"
          onKeyDown={(event) => {
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
              event.preventDefault();
              onTabChange((prev) => (prev === "preflight" ? "versions" : "preflight"));
            }
          }}
          className="grid grid-cols-2 border-b border-border bg-surface-page"
        >
          <button
            type="button"
            role="tab"
            id="tab-preflight"
            aria-selected={activeTab === "preflight"}
            aria-controls="panel-preflight"
            onClick={() => onTabChange("preflight")}
            className={`min-h-touch border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors ${
              activeTab === "preflight"
                ? "border-primary bg-surface text-primary"
                : "border-transparent text-muted hover:text-text"
            }`}
          >
            Kiểm tra &amp; Nộp bài
          </button>
          <button
            type="button"
            role="tab"
            id="tab-versions"
            aria-selected={activeTab === "versions"}
            aria-controls="panel-versions"
            onClick={() => onTabChange("versions")}
            className={`min-h-touch border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors ${
              activeTab === "versions"
                ? "border-primary bg-surface text-primary"
                : "border-transparent text-muted hover:text-text"
            }`}
          >
            Lịch sử ({history.versionsTotal > 0 ? history.versionsTotal : submission.currentVersion}
            )
          </button>
        </div>

        <div className="p-4 sm:p-5">
          {activeTab === "preflight" ? (
            <div role="tabpanel" id="panel-preflight" aria-labelledby="tab-preflight">
              <PreflightSubmitPanel
                team={team}
                submissionStatus={submission.status}
                currentVersion={submission.currentVersion}
                submittedVersion={submission.submittedVersion}
                files={submission.files}
                filesChangedAfterPreflight={filesChangedAfterPreflight}
                hasUnsavedChanges={hasUnsavedChanges}
                isSavingDraft={isSavingDraft}
                restoringVersion={restoringVersion}
                hasValidationErrors={hasValidationErrors}
                preflightResult={preflight.preflightResult}
                preflightLoading={preflight.preflightLoading}
                preflightError={preflightError}
                submitLoading={preflight.submitLoading}
                submitError={submitError}
                submitSuccessMessage={submitSuccessMessage}
                onRunPreflight={preflight.handleRunPreflight}
                onSubmitOfficial={preflight.handleSubmitOfficial}
                onJumpToSection={jumpToSection}
              />
            </div>
          ) : (
            <div role="tabpanel" id="panel-versions" aria-labelledby="tab-versions">
              <VersionHistoryPanel
                versions={history.versions}
                page={history.versionsPage}
                totalPages={history.versionsTotalPages}
                total={history.versionsTotal}
                loading={history.versionsLoading}
                error={history.versionsError}
                restoreFeedback={restoreFeedback}
                currentVersion={submission.currentVersion}
                submittedVersion={submission.submittedVersion}
                editable={editable}
                hasUnsavedChanges={hasUnsavedChanges}
                restoringVersion={restoringVersion}
                onPageChange={(nextPage) => {
                  void history.loadVersions(submission.submissionId, nextPage);
                }}
                onRefresh={() => {
                  void history.loadVersions(submission.submissionId, history.versionsPage);
                }}
                onRestore={onRestoreVersion}
              />
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
