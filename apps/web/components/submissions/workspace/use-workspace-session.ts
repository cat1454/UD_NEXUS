// Trạng thái và ref dùng chung của không gian soạn bài SC-10. Mỗi hook còn lại lo một nghiệp vụ và nhận `session`.
import { useCallback, useEffect, useRef, useState } from "react";

import type { ActiveFieldLockItem, SubmissionDetailResponse } from "@/lib/submissions/api-client";
import type { LocalDraftSnapshot } from "@/lib/submissions/local-draft-storage";
import type { DraftEditorContent, SaveUiState } from "@/lib/submissions/workspace-model";

import type { LoadState, RestoreFeedback, WorkspaceError } from "./types";

export function useWorkspaceSession(serverNowIso: string) {
  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });
  const [content, setContent] = useState<DraftEditorContent>({ fields: {}, linkValues: {} });
  const [serverContent, setServerContent] = useState<DraftEditorContent>({
    fields: {},
    linkValues: {},
  });
  const [saveUiState, setSaveUiState] = useState<SaveUiState>({ phase: "idle" });
  const [localRecoveryOffer, setLocalRecoveryOffer] = useState<LocalDraftSnapshot | null>(null);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [serverReportedDeadlinePassed, setServerReportedDeadlinePassed] = useState(false);
  const [restoreFeedback, setRestoreFeedback] = useState<RestoreFeedback | null>(null);
  const [preflightError, setPreflightError] = useState<WorkspaceError | null>(null);
  const [submitError, setSubmitError] = useState<WorkspaceError | null>(null);
  const [submitSuccessMessage, setSubmitSuccessMessage] = useState<string | null>(null);
  const [filesChangedAfterPreflight, setFilesChangedAfterPreflight] = useState(false);

  // Refs chống stale closure, race condition & double submit
  const submissionRef = useRef<SubmissionDetailResponse | null>(null);
  const contentRef = useRef<DraftEditorContent>(content);
  const serverVersionRef = useRef(0);
  const editRevisionRef = useRef(0);
  const savedRevisionRef = useRef(0);
  /** Revision cao nhất đã được máy chủ bảo toàn (API-29 200 hoặc 409 VERSION_CONFLICT kèm recoveryVersion). */
  const preservedRevisionRef = useRef(0);
  const saveInFlightRef = useRef<Promise<boolean> | null>(null);
  const restoringInFlightRef = useRef(false);
  const preflightFilesSignatureRef = useRef<string | null>(null);
  const filesMutationSeqRef = useRef(0);
  /** Giữ lại UUID Idempotency-Key của lần nộp gặp lỗi mạng/5xx để lần thử lại nhận cùng biên nhận (PR #288). */
  const pendingSubmitIdempotencyRef = useRef<{
    readonly key: string;
    readonly version: number;
  } | null>(null);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rateLimitTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lockHeartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeOwnLockFieldRef = useRef<string | null>(null);
  const saveUiPhaseRef = useRef<SaveUiState["phase"]>("idle");
  const localRecoveryOfferRef = useRef<LocalDraftSnapshot | null>(null);
  const editableRef = useRef(true);
  const mountedRef = useRef(true);
  const serverClockOffsetMsRef = useRef<number>(0);

  useEffect(() => {
    mountedRef.current = true;
    const serverMs = Date.parse(serverNowIso);
    if (!Number.isNaN(serverMs)) {
      serverClockOffsetMsRef.current = serverMs - Date.now();
    }
    return () => {
      mountedRef.current = false;
    };
  }, [serverNowIso]);

  useEffect(() => {
    saveUiPhaseRef.current = saveUiState.phase;
  }, [saveUiState.phase]);

  useEffect(() => {
    localRecoveryOfferRef.current = localRecoveryOffer;
  }, [localRecoveryOffer]);

  const clearAutosaveTimer = useCallback(() => {
    if (autosaveTimerRef.current !== null) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
  }, []);

  const clearRateLimitTimer = useCallback(() => {
    if (rateLimitTimerRef.current !== null) {
      clearInterval(rateLimitTimerRef.current);
      rateLimitTimerRef.current = null;
    }
  }, []);

  const clearLockHeartbeat = useCallback(() => {
    if (lockHeartbeatTimerRef.current !== null) {
      clearInterval(lockHeartbeatTimerRef.current);
      lockHeartbeatTimerRef.current = null;
    }
  }, []);

  const upsertFieldLock = useCallback((nextLock: ActiveFieldLockItem) => {
    setLoadState((prev) => {
      if (prev.status !== "ready") return prev;
      const filtered = prev.submission.fieldLocks.filter(
        (item) => item.fieldKey !== nextLock.fieldKey,
      );
      const updatedSubmission: SubmissionDetailResponse = {
        ...prev.submission,
        fieldLocks: [...filtered, nextLock].sort((a, b) => a.fieldKey.localeCompare(b.fieldKey)),
      };
      submissionRef.current = updatedSubmission;
      return { ...prev, submission: updatedSubmission };
    });
  }, []);

  const removeFieldLock = useCallback((fieldKey: string) => {
    setLoadState((prev) => {
      if (prev.status !== "ready") return prev;
      const updatedSubmission: SubmissionDetailResponse = {
        ...prev.submission,
        fieldLocks: prev.submission.fieldLocks.filter((item) => item.fieldKey !== fieldKey),
      };
      submissionRef.current = updatedSubmission;
      return { ...prev, submission: updatedSubmission };
    });
  }, []);

  return {
    // Ref, setter và hàm ở đây có danh tính ổn định suốt vòng đời component.
    session: {
      submissionRef,
      contentRef,
      serverVersionRef,
      editRevisionRef,
      savedRevisionRef,
      preservedRevisionRef,
      saveInFlightRef,
      restoringInFlightRef,
      preflightFilesSignatureRef,
      filesMutationSeqRef,
      pendingSubmitIdempotencyRef,
      autosaveTimerRef,
      rateLimitTimerRef,
      lockHeartbeatTimerRef,
      activeOwnLockFieldRef,
      saveUiPhaseRef,
      localRecoveryOfferRef,
      editableRef,
      mountedRef,
      serverClockOffsetMsRef,
      setLoadState,
      setContent,
      setServerContent,
      setSaveUiState,
      setLocalRecoveryOffer,
      setLockNotice,
      setSessionExpired,
      setServerReportedDeadlinePassed,
      setRestoreFeedback,
      setPreflightError,
      setSubmitError,
      setSubmitSuccessMessage,
      setFilesChangedAfterPreflight,
      clearAutosaveTimer,
      clearRateLimitTimer,
      clearLockHeartbeat,
      upsertFieldLock,
      removeFieldLock,
    },
    loadState,
    content,
    serverContent,
    saveUiState,
    localRecoveryOffer,
    lockNotice,
    sessionExpired,
    serverReportedDeadlinePassed,
    restoreFeedback,
    preflightError,
    submitError,
    submitSuccessMessage,
    filesChangedAfterPreflight,
  };
}

export type WorkspaceSession = ReturnType<typeof useWorkspaceSession>["session"];
