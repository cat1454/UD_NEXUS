"use client";
// Không gian soạn và nộp bài desktop-first SC-10 (/teams/[teamId]/submissions/[roundId], T-074, T-089).
// Tích hợp đầy đủ API-22, API-28, API-167, API-29..API-35, API-37 và API-38.
import { useState } from "react";

import {
  AUTOSAVE_DEBOUNCE_MS,
  areDraftContentsEqual,
  resolveWorkspaceEditability,
  validateLinkValues,
} from "@/lib/submissions/workspace-model";

import { formatRoundLabel } from "@/lib/rounds/round-label";

import { SubmissionEditorFields } from "./submission-editor-fields";
import { SubmissionWorkspaceHeader } from "./submission-workspace-header";
import { describePendingFileChange, isDeadlinePassed } from "./workspace/submit-gate";
import type { UtilityTab } from "./workspace/types";
import { useDeadlineRecheck } from "./workspace/use-deadline-recheck";
import { useDraftEditing } from "./workspace/use-draft-editing";
import { useDraftSave } from "./workspace/use-draft-save";
import { useFieldLocks } from "./workspace/use-field-locks";
import { usePreflightSubmit } from "./workspace/use-preflight-submit";
import { useSubmissionFiles } from "./workspace/use-submission-files";
import { useSubmissionVersions } from "./workspace/use-submission-versions";
import { useVersionRestore } from "./workspace/use-version-restore";
import { useWorkspaceLifecycle } from "./workspace/use-workspace-lifecycle";
import { useReloadLatest, useWorkspaceLoader } from "./workspace/use-workspace-loader";
import { useWorkspaceSession } from "./workspace/use-workspace-session";
import { WorkspaceBanners } from "./workspace/workspace-banners";
import { WorkspaceLoadState } from "./workspace/workspace-load-state";
import { WorkspaceSidebar } from "./workspace/workspace-sidebar";

export interface SubmissionWorkspaceProps {
  readonly teamId: string;
  readonly roundId: string;
  readonly currentUserId: string;
  readonly serverNowIso: string;
  /** Tùy chọn ghi đè thời gian debounce (chỉ dùng trong kiểm thử tự động). */
  readonly autosaveDebounceMs?: number;
}

export function SubmissionWorkspace({
  teamId,
  roundId,
  currentUserId,
  serverNowIso,
  autosaveDebounceMs = AUTOSAVE_DEBOUNCE_MS,
}: SubmissionWorkspaceProps) {
  const { session, loadState, clockIso, content, saveUiState, ...view } = useWorkspaceSession(
    currentUserId,
    serverNowIso,
  );
  const [activeTab, setActiveTab] = useState<UtilityTab>("preflight");
  const target = { teamId, roundId, currentUserId };

  // Thứ tự gọi hook cũng là thứ tự chạy effect: mở hồ sơ trước, theo dõi mạng và rời trang sau cùng.
  const history = useSubmissionVersions(session);
  const { loadVersions } = history;
  const { hydrateWorkspace, retryLoad } = useWorkspaceLoader(session, target, loadVersions);

  const handleDeadlineReached = useDeadlineRecheck(session, { teamId, roundId });

  // Tính quyền chỉnh sửa theo dữ liệu máy chủ
  const editability =
    loadState.status === "ready"
      ? resolveWorkspaceEditability({
          submissionStatus: loadState.submission.status,
          teamStatus: loadState.team.status,
          roundStatus:
            loadState.team.currentRound?.id === roundId
              ? loadState.team.currentRound.status
              : undefined,
          serverReportedDeadlinePassed:
            view.serverReportedDeadlinePassed ||
            isDeadlinePassed(loadState.submission.deadlineAt, clockIso),
        })
      : { editable: false, reason: null };

  const { performSave, scheduleAutosave } = useDraftSave(session, {
    currentUserId,
    autosaveDebounceMs,
    editable: editability.editable,
    loadVersions,
  });
  const draft = useDraftEditing(session, {
    currentUserId,
    localRecoveryOffer: view.localRecoveryOffer,
    scheduleAutosave,
  });
  const locks = useFieldLocks(session, currentUserId);
  useWorkspaceLifecycle(session, {
    serverNowIso,
    performSave,
    releaseHeldLock: locks.releaseHeldLock,
  });

  const files = useSubmissionFiles(session, target);
  const { restoringVersion, restoreFeedback, resetRestoreFeedback, handleRestoreVersion } =
    useVersionRestore(session, { currentUserId, performSave, loadVersions });
  const preflight = usePreflightSubmit(session, {
    teamId,
    roundId,
    performSave,
    loadVersions,
    isFileChangePending: files.isFileChangePending,
  });
  const { reloadingLatest, handleReloadLatest } = useReloadLatest(
    session,
    target,
    hydrateWorkspace,
    () => {
      files.resetFileFeedback();
      resetRestoreFeedback();
      preflight.resetPreflightFeedback();
    },
  );

  if (loadState.status !== "ready") {
    return (
      <WorkspaceLoadState
        loadState={loadState}
        teamId={teamId}
        roundId={roundId}
        onRetry={retryLoad}
      />
    );
  }

  const { team, submission } = loadState;
  const linkErrors = validateLinkValues(content.linkValues);
  const hasValidationErrors = Object.keys(linkErrors).length > 0;
  const hasUnsavedChanges = !areDraftContentsEqual(content, view.serverContent);
  const roundLabel =
    team.currentRound?.id === roundId
      ? formatRoundLabel(team.currentRound.seq, team.currentRound.name)
      : "Hồ sơ vòng thi";
  const saveManually = () => {
    void performSave("MANUAL");
  };
  const reloadLatest = () => {
    void handleReloadLatest();
  };

  return (
    <div className="space-y-6">
      <SubmissionWorkspaceHeader
        team={team}
        submission={submission}
        roundLabel={roundLabel}
        saveUiState={saveUiState}
        editable={editability.editable}
        restoringVersion={restoringVersion}
        hasValidationErrors={hasValidationErrors}
        reloadingLatest={reloadingLatest}
        onManualSave={saveManually}
        onReloadLatest={reloadLatest}
      />

      <WorkspaceBanners
        saveUiState={saveUiState}
        sessionExpired={view.sessionExpired}
        reloadingLatest={reloadingLatest}
        restoringVersion={restoringVersion}
        localRecoveryOffer={view.localRecoveryOffer}
        serverVersion={submission.currentVersion}
        editability={editability}
        onReloadLatest={reloadLatest}
        onOpenVersionHistory={() => setActiveTab("versions")}
        onRestoreLocal={draft.handleRestoreLocalOffer}
        onDiscardLocal={draft.handleDiscardLocalOffer}
        onRetrySave={saveManually}
      />

      {/* Bố cục chính 2 cột desktop-first: Soạn thảo rộng rãi bên trái + Thanh công cụ dính bên phải */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          <SubmissionEditorFields
            content={content}
            serverLinks={submission.links}
            files={submission.files}
            fieldLocks={submission.fieldLocks}
            currentUserId={currentUserId}
            activeOwnLockField={locks.activeOwnLockField}
            linkErrors={linkErrors}
            editable={
              editability.editable && saveUiState.phase !== "conflict" && restoringVersion === null
            }
            filesEditable={editability.editable && restoringVersion === null}
            filesEditabilityReason={editability.reason}
            lockNotice={view.lockNotice}
            fileState={files.fileState}
            onFieldChange={draft.handleFieldChange}
            onLinkChange={draft.handleLinkChange}
            onFieldFocus={locks.handleFieldFocus}
            onFieldBlur={locks.handleFieldBlur}
            onUploadFile={files.handleUploadFile}
            onFileValidationError={files.handleClientFileValidationError}
            onClearFileUploadFeedback={files.handleClearFileUploadFeedback}
            onRefreshFiles={async () => {
              await files.refreshSubmissionFilesOnly();
            }}
            onDownloadFile={files.handleDownloadFile}
            onDeleteFile={files.handleDeleteFile}
          />
        </div>

        <WorkspaceSidebar
          team={team}
          submission={submission}
          serverNowIso={clockIso}
          onDeadlineReached={() => {
            void handleDeadlineReached();
          }}
          closedReason={editability.reason}
          pendingFileReason={describePendingFileChange({
            uploading: files.fileState.uploading,
            deleting: files.fileState.deletingFileId !== null,
          })}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          editable={editability.editable}
          hasUnsavedChanges={hasUnsavedChanges}
          hasValidationErrors={hasValidationErrors}
          isSavingDraft={saveUiState.phase === "saving"}
          preflight={preflight}
          preflightError={preflight.preflightError}
          submitError={view.submitError}
          submitSuccessMessage={view.submitSuccessMessage}
          filesChangedAfterPreflight={view.filesChangedAfterPreflight}
          history={history}
          restoringVersion={restoringVersion}
          restoreFeedback={restoreFeedback}
          onRestoreVersion={handleRestoreVersion}
        />
      </div>
    </div>
  );
}
