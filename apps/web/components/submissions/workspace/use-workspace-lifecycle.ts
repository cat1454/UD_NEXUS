// Phản ứng với mạng, đóng trang và rời trang khi đang soạn bài.
import { useCallback, useEffect, useRef } from "react";

import { useBeforeUnloadGuard } from "@/components/ui/unsaved-changes";
import { pruneExpiredLocks } from "@/lib/submissions/workspace-model";
import type { PerformSave } from "./use-draft-save";
import type { WorkspaceSession } from "./use-workspace-session";

interface WorkspaceLifecycleOptions {
  readonly serverNowIso: string;
  readonly performSave: PerformSave;
  readonly releaseHeldLock: () => void;
}

export function useWorkspaceLifecycle(
  session: WorkspaceSession,
  { serverNowIso, performSave, releaseHeldLock }: WorkspaceLifecycleOptions,
): void {
  const {
    revisions,
    autosaveTimer,
    rateLimitTimer,
    saveInFlightRef,
    saveUiPhaseRef,
    setSaveUiState,
    updateSubmission,
  } = session;

  const serverClockOffsetMsRef = useRef(0);

  useEffect(() => {
    const serverMs = Date.parse(serverNowIso);
    if (!Number.isNaN(serverMs)) {
      serverClockOffsetMsRef.current = serverMs - Date.now();
    }
  }, [serverNowIso]);

  const hasUnsaved = useCallback(
    () => revisions.hasUnsaved() || saveInFlightRef.current !== null,
    [revisions, saveInFlightRef],
  );
  useBeforeUnloadGuard(hasUnsaved);

  // Lắng nghe trạng thái mạng, dọn khóa hết hạn và nhả khóa khi rời trang.
  useEffect(() => {
    function handleOffline() {
      autosaveTimer.clear();
      setSaveUiState({ phase: "offline" });
    }

    function handleOnline() {
      if (revisions.hasUnsaved() && saveUiPhaseRef.current !== "conflict") {
        void performSave("AUTOSAVE");
      } else if (saveUiPhaseRef.current === "offline") {
        setSaveUiState({ phase: "idle" });
      }
    }

    const expirySweep = setInterval(() => {
      const referenceNowMs = Date.now() + serverClockOffsetMsRef.current;
      updateSubmission((current) => {
        const fieldLocks = pruneExpiredLocks(current.fieldLocks, referenceNowMs);
        return fieldLocks.length === current.fieldLocks.length
          ? current
          : { ...current, fieldLocks };
      });
    }, 5000);

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    window.addEventListener("pagehide", releaseHeldLock);

    return () => {
      clearInterval(expirySweep);
      autosaveTimer.clear();
      rateLimitTimer.clear();
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("pagehide", releaseHeldLock);
      releaseHeldLock();
    };
  }, [
    autosaveTimer,
    performSave,
    rateLimitTimer,
    releaseHeldLock,
    revisions,
    saveUiPhaseRef,
    setSaveUiState,
    updateSubmission,
  ]);
}
