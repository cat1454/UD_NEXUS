// Khôi phục một phiên bản cũ mà không làm mất nội dung đang soạn (API-33).
import { useCallback, useState } from "react";

import { restoreSubmissionVersion } from "@/lib/submissions/api-client";
import { clearLocalDraftSnapshot } from "@/lib/submissions/local-draft-storage";
import { buildDraftContentFromServer } from "@/lib/submissions/workspace-model";

import { describeBlockedRestore, resolveRestoreFailure } from "./restore-feedback";
import type { RestoreFeedback } from "./types";
import type { PerformSave } from "./use-draft-save";
import type { LoadVersions } from "./use-submission-versions";
import type { WorkspaceSession } from "./use-workspace-session";

type RestoredVersion = Awaited<ReturnType<typeof restoreSubmissionVersion>>;

interface VersionRestoreOptions {
  readonly currentUserId: string;
  readonly performSave: PerformSave;
  readonly loadVersions: LoadVersions;
}

export function useVersionRestore(
  session: WorkspaceSession,
  { currentUserId, performSave, loadVersions }: VersionRestoreOptions,
) {
  const {
    revisions,
    autosaveTimer,
    rateLimitTimer,
    submissionRef,
    contentRef,
    serverVersionRef,
    saveInFlightRef,
    restoringInFlightRef,
    pendingSubmitIdempotencyRef,
    saveUiPhaseRef,
    localRecoveryOfferRef,
    mountedRef,
    setContent,
    setServerContent,
    setSaveUiState,
    setSessionExpired,
    setServerReportedDeadlinePassed,
    updateSubmission,
    upsertFieldLock,
    saveLocalCopy,
  } = session;

  const [restoringVersion, setRestoringVersion] = useState<number | null>(null);
  const [restoreFeedback, setRestoreFeedback] = useState<RestoreFeedback | null>(null);

  const resetRestoreFeedback = useCallback(() => {
    setRestoreFeedback(null);
  }, []);

  /**
   * Bảo toàn thay đổi chưa lưu trước khi khôi phục, trả `false` khi chưa thể.
   * Chỉ bỏ qua lưu khi máy chủ đã giữ đúng nội dung hiện tại (bản nháp hoặc bản `LOCAL_RECOVERY`).
   * Nếu người dùng đã gõ thêm sau đó, bắt buộc phải lưu thành công, nếu không thì giữ nguyên bản cục bộ.
   */
  const preserveCurrentDraft = useCallback(
    async (submissionId: string): Promise<boolean> => {
      if (!revisions.hasUnpreserved()) return true;

      const phase = saveUiPhaseRef.current;
      const canSave = phase !== "conflict" && phase !== "version_limit_reached";
      if (canSave && (await performSave("MANUAL")) && !revisions.hasUnpreserved()) return true;

      saveLocalCopy(submissionId);
      if (mountedRef.current) setRestoreFeedback(describeBlockedRestore(saveUiPhaseRef.current));
      return false;
    },
    [mountedRef, performSave, revisions, saveLocalCopy, saveUiPhaseRef],
  );

  const applyRestoredVersion = useCallback(
    (submissionId: string, restored: RestoredVersion, startRevision: number) => {
      const restoredDraft = buildDraftContentFromServer(restored.fields, restored.links);
      serverVersionRef.current = restored.version;
      pendingSubmitIdempotencyRef.current = null;
      setServerContent(restoredDraft);
      updateSubmission((current) => ({
        ...current,
        status: restored.status,
        currentVersion: restored.version,
        fields: restored.fields,
        links: restored.links,
      }));
      void loadVersions(submissionId, 1);

      // Phòng vệ lớp 2: nếu vẫn có chỉnh sửa cục bộ mới phát sinh trong lúc chờ API-33,
      // giữ nguyên nội dung người dùng vừa gõ và bản sao localStorage thay vì ghi đè.
      if (revisions.isEditedSince(startRevision)) {
        setSaveUiState({ phase: "dirty" });
        setRestoreFeedback({
          tone: "warning",
          message: `Phiên bản #${restored.version} đã được khôi phục trên máy chủ, nhưng chỉnh sửa mới của bạn trên trình duyệt vẫn được giữ nguyên.`,
          hint: "Kiểm tra lại nội dung đang mở rồi bấm Lưu bản thủ công hoặc Làm mới để lấy bản đã khôi phục.",
        });
        return;
      }

      contentRef.current = restoredDraft;
      revisions.reset();
      if (localRecoveryOfferRef.current === null) {
        clearLocalDraftSnapshot(currentUserId, submissionId);
      }
      setContent(restoredDraft);
      saveUiPhaseRef.current = "saved";
      setSaveUiState({
        phase: "saved",
        savedAtIso: new Date().toISOString(),
        version: restored.version,
      });
      setRestoreFeedback({
        tone: "success",
        message: `Đã khôi phục nội dung từ phiên bản #${restored.restoredFromVersion} thành phiên bản #${restored.version}.`,
      });
    },
    [
      contentRef,
      currentUserId,
      loadVersions,
      localRecoveryOfferRef,
      pendingSubmitIdempotencyRef,
      revisions,
      saveUiPhaseRef,
      serverVersionRef,
      setContent,
      setSaveUiState,
      setServerContent,
      updateSubmission,
    ],
  );

  const applyRestoreFailure = useCallback(
    (submissionId: string, version: number, error: unknown) => {
      const failure = resolveRestoreFailure(error, version);
      setRestoreFeedback(failure.feedback);
      if (failure.kind === "session_expired") setSessionExpired(true);
      if (failure.kind === "deadline_passed") setServerReportedDeadlinePassed(true);
      if (failure.kind === "version_missing") void loadVersions(submissionId, 1);
      if (failure.kind === "field_locked" && failure.lock !== null) upsertFieldLock(failure.lock);
    },
    [loadVersions, setServerReportedDeadlinePassed, setSessionExpired, upsertFieldLock],
  );

  const handleRestoreVersion = useCallback(
    async (version: number): Promise<boolean> => {
      const submission = submissionRef.current;
      if (submission === null || restoringInFlightRef.current) return false;
      const { submissionId } = submission;

      restoringInFlightRef.current = true;
      autosaveTimer.clear();
      rateLimitTimer.clear();
      setRestoringVersion(version);
      setRestoreFeedback(null);

      try {
        // Chờ mọi lượt tự lưu / lưu thủ công đang chạy xong trước khi quyết định có thể khôi phục hay không.
        if (saveInFlightRef.current !== null) {
          await saveInFlightRef.current;
          if (!mountedRef.current) return false;
        }
        if (!(await preserveCurrentDraft(submissionId))) return false;

        const startRevision = revisions.latest();
        const restored = await restoreSubmissionVersion(submissionId, version);
        if (mountedRef.current) applyRestoredVersion(submissionId, restored, startRevision);
        return true;
      } catch (error) {
        if (mountedRef.current) applyRestoreFailure(submissionId, version, error);
        return false;
      } finally {
        restoringInFlightRef.current = false;
        if (mountedRef.current) {
          setRestoringVersion(null);
        }
      }
    },
    [
      applyRestoreFailure,
      applyRestoredVersion,
      autosaveTimer,
      mountedRef,
      preserveCurrentDraft,
      rateLimitTimer,
      restoringInFlightRef,
      revisions,
      saveInFlightRef,
      submissionRef,
    ],
  );

  return { restoringVersion, restoreFeedback, resetRestoreFeedback, handleRestoreVersion };
}
