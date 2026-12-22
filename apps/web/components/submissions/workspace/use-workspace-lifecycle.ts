// Phản ứng với mạng, đóng trang và rời trang khi đang soạn bài.
import { useEffect } from "react";

import type { SubmissionDetailResponse } from "@/lib/submissions/api-client";
import { pruneExpiredLocks } from "@/lib/submissions/workspace-model";
import type { PerformSave } from "./use-draft-save";
import type { ReleaseOwnLock } from "./use-field-locks";

import type { WorkspaceSession } from "./use-workspace-session";

export function useWorkspaceLifecycle(
  session: WorkspaceSession,
  performSave: PerformSave,
  releaseOwnLock: ReleaseOwnLock,
): void {
  const {
    submissionRef,
    editRevisionRef,
    savedRevisionRef,
    saveInFlightRef,
    activeOwnLockFieldRef,
    saveUiPhaseRef,
    serverClockOffsetMsRef,
    setLoadState,
    setSaveUiState,
    clearAutosaveTimer,
    clearRateLimitTimer,
    clearLockHeartbeat,
  } = session;

  // Lắng nghe trạng thái mạng, dọn khóa hết hạn, bảo vệ beforeunload và nhả khóa khi rời trang.
  useEffect(() => {
    function handleOffline() {
      clearAutosaveTimer();
      setSaveUiState({ phase: "offline" });
    }

    function handleOnline() {
      if (
        editRevisionRef.current > savedRevisionRef.current &&
        saveUiPhaseRef.current !== "conflict"
      ) {
        void performSave("AUTOSAVE");
      } else if (saveUiPhaseRef.current === "offline") {
        setSaveUiState({ phase: "idle" });
      }
    }

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (editRevisionRef.current > savedRevisionRef.current || saveInFlightRef.current !== null) {
        event.preventDefault();
        event.returnValue = "";
      }
    }

    function releaseHeldLock() {
      const heldField = activeOwnLockFieldRef.current;
      if (heldField !== null) {
        void releaseOwnLock(heldField, true);
      }
    }

    const expirySweep = setInterval(() => {
      const referenceNowMs = Date.now() + serverClockOffsetMsRef.current;
      setLoadState((prev) => {
        if (prev.status !== "ready" || prev.submission.fieldLocks.length === 0) return prev;
        const nextLocks = pruneExpiredLocks(prev.submission.fieldLocks, referenceNowMs);
        if (nextLocks.length === prev.submission.fieldLocks.length) return prev;
        const updated: SubmissionDetailResponse = {
          ...prev.submission,
          fieldLocks: nextLocks,
        };
        submissionRef.current = updated;
        return { ...prev, submission: updated };
      });
    }, 5000);

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", releaseHeldLock);

    return () => {
      clearInterval(expirySweep);
      clearAutosaveTimer();
      clearRateLimitTimer();
      clearLockHeartbeat();
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", releaseHeldLock);
      releaseHeldLock();
    };
  }, [
    activeOwnLockFieldRef,
    clearAutosaveTimer,
    clearLockHeartbeat,
    clearRateLimitTimer,
    editRevisionRef,
    performSave,
    releaseOwnLock,
    saveInFlightRef,
    saveUiPhaseRef,
    savedRevisionRef,
    serverClockOffsetMsRef,
    setLoadState,
    setSaveUiState,
    submissionRef,
  ]);
}
