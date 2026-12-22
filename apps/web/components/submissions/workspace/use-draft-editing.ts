// Nhận thay đổi từ ô nhập, giữ bản sao trên trình duyệt và mời khôi phục bản sao còn sót.
import { useCallback } from "react";

import {
  clearLocalDraftSnapshot,
  type LocalDraftSnapshot,
} from "@/lib/submissions/local-draft-storage";
import type { DraftEditorContent } from "@/lib/submissions/workspace-model";

import { isBrowserOffline, type ScheduleAutosave } from "./use-draft-save";
import type { WorkspaceSession } from "./use-workspace-session";

interface DraftEditingOptions {
  readonly currentUserId: string;
  readonly localRecoveryOffer: LocalDraftSnapshot | null;
  readonly scheduleAutosave: ScheduleAutosave;
}

export function useDraftEditing(
  session: WorkspaceSession,
  { currentUserId, localRecoveryOffer, scheduleAutosave }: DraftEditingOptions,
) {
  const {
    revisions,
    submissionRef,
    contentRef,
    restoringInFlightRef,
    pendingSubmitIdempotencyRef,
    saveUiPhaseRef,
    setContent,
    setSaveUiState,
    setLocalRecoveryOffer,
    saveLocalCopy,
    clearSubmitFeedback,
  } = session;

  const applyLocalEdit = useCallback(
    (nextContent: DraftEditorContent) => {
      if (restoringInFlightRef.current) return;
      contentRef.current = nextContent;
      setContent(nextContent);
      revisions.markEdited();
      pendingSubmitIdempotencyRef.current = null;
      setLocalRecoveryOffer(null);
      clearSubmitFeedback();

      const submission = submissionRef.current;
      if (submission !== null) saveLocalCopy(submission.submissionId);

      const phase = saveUiPhaseRef.current;
      if (phase === "conflict" || phase === "version_limit_reached") return;
      if (isBrowserOffline()) {
        setSaveUiState({ phase: "offline" });
        return;
      }
      if (phase !== "rate_limited") {
        setSaveUiState({ phase: "dirty" });
        scheduleAutosave();
      }
    },
    [
      clearSubmitFeedback,
      contentRef,
      pendingSubmitIdempotencyRef,
      restoringInFlightRef,
      revisions,
      saveLocalCopy,
      saveUiPhaseRef,
      scheduleAutosave,
      setContent,
      setLocalRecoveryOffer,
      setSaveUiState,
      submissionRef,
    ],
  );

  const handleFieldChange = useCallback(
    (fieldKey: string, value: string) => {
      const prev = contentRef.current;
      applyLocalEdit({
        fields: { ...prev.fields, [fieldKey]: value },
        linkValues: prev.linkValues,
      });
    },
    [applyLocalEdit, contentRef],
  );

  const handleLinkChange = useCallback(
    (fieldKey: string, value: string) => {
      const prev = contentRef.current;
      applyLocalEdit({
        fields: prev.fields,
        linkValues: { ...prev.linkValues, [fieldKey]: value },
      });
    },
    [applyLocalEdit, contentRef],
  );

  const handleRestoreLocalOffer = useCallback(() => {
    if (localRecoveryOffer === null) return;
    applyLocalEdit({
      fields: { ...contentRef.current.fields, ...localRecoveryOffer.fields },
      linkValues: { ...contentRef.current.linkValues, ...localRecoveryOffer.linkValues },
    });
    setLocalRecoveryOffer(null);
  }, [applyLocalEdit, contentRef, localRecoveryOffer, setLocalRecoveryOffer]);

  const handleDiscardLocalOffer = useCallback(() => {
    const submission = submissionRef.current;
    if (submission !== null) {
      clearLocalDraftSnapshot(currentUserId, submission.submissionId);
    }
    setLocalRecoveryOffer(null);
  }, [currentUserId, setLocalRecoveryOffer, submissionRef]);

  return { handleFieldChange, handleLinkChange, handleRestoreLocalOffer, handleDiscardLocalOffer };
}
