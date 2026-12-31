// Trạng thái dùng chung của không gian soạn bài SC-10. Mỗi hook còn lại lo một nghiệp vụ và nhận `session`.
// Trạng thái chỉ một hook cần thì đặt trong chính hook đó.
import { useCallback, useEffect, useRef, useState } from "react";

import type { ActiveFieldLockItem, SubmissionDetailResponse } from "@/lib/submissions/api-client";
import {
  writeLocalDraftSnapshot,
  type LocalDraftSnapshot,
} from "@/lib/submissions/local-draft-storage";
import type { DraftEditorContent, SaveUiState } from "@/lib/submissions/workspace-model";

import { createDraftRevisions } from "./draft-revisions";
import { createPreflightFiles } from "./preflight-files";
import { createServerClock } from "./server-clock";
import { createInterval, createTimeout } from "./single-timer";
import type { LoadState, WorkspaceError } from "./types";

export function useWorkspaceSession(currentUserId: string, serverNowIso: string) {
  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });
  const [serverClock] = useState(() => createServerClock(serverNowIso));
  const [clockIso, setClockIso] = useState(serverNowIso);
  const [content, setContent] = useState<DraftEditorContent>({ fields: {}, linkValues: {} });
  const [serverContent, setServerContent] = useState<DraftEditorContent>({
    fields: {},
    linkValues: {},
  });
  const [saveUiState, setSaveUiState] = useState<SaveUiState>({ phase: "idle" });
  const [localRecoveryOffer, setLocalRecoveryOfferState] = useState<LocalDraftSnapshot | null>(
    null,
  );
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [serverReportedDeadlinePassed, setServerReportedDeadlinePassed] = useState(false);
  const [submitError, setSubmitError] = useState<WorkspaceError | null>(null);
  const [submitSuccessMessage, setSubmitSuccessMessage] = useState<string | null>(null);
  const [filesChangedAfterPreflight, setFilesChangedAfterPreflight] = useState(false);

  const [revisions] = useState(createDraftRevisions);
  const [preflightFiles] = useState(createPreflightFiles);
  const [autosaveTimer] = useState(createTimeout);
  const [rateLimitTimer] = useState(createInterval);

  // Refs chống stale closure, race condition & double submit
  const submissionRef = useRef<SubmissionDetailResponse | null>(null);
  const contentRef = useRef<DraftEditorContent>(content);
  const serverVersionRef = useRef(0);
  const saveInFlightRef = useRef<Promise<boolean> | null>(null);
  const restoringInFlightRef = useRef(false);
  /** Giữ lại UUID Idempotency-Key của lần nộp gặp lỗi mạng/5xx để lần thử lại nhận cùng biên nhận (PR #288). */
  const pendingSubmitIdempotencyRef = useRef<{
    readonly key: string;
    readonly version: number;
  } | null>(null);
  const saveUiPhaseRef = useRef<SaveUiState["phase"]>("idle");
  const localRecoveryOfferRef = useRef<LocalDraftSnapshot | null>(null);
  const editableRef = useRef(true);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    saveUiPhaseRef.current = saveUiState.phase;
  }, [saveUiState.phase]);

  /** Sửa hồ sơ đang mở; bỏ qua khi hồ sơ chưa tải xong hoặc `update` trả lại đúng hồ sơ cũ. */
  const updateSubmission = useCallback(
    (update: (current: SubmissionDetailResponse) => SubmissionDetailResponse) => {
      setLoadState((prev) => {
        if (prev.status !== "ready") return prev;
        const next = update(prev.submission);
        if (next === prev.submission) return prev;
        submissionRef.current = next;
        return { ...prev, submission: next };
      });
    },
    [],
  );

  const upsertFieldLock = useCallback(
    (nextLock: ActiveFieldLockItem) => {
      updateSubmission((current) => ({
        ...current,
        fieldLocks: [
          ...current.fieldLocks.filter((item) => item.fieldKey !== nextLock.fieldKey),
          nextLock,
        ].sort((a, b) => a.fieldKey.localeCompare(b.fieldKey)),
      }));
    },
    [updateSubmission],
  );

  const setLocalRecoveryOffer = useCallback((offer: LocalDraftSnapshot | null) => {
    localRecoveryOfferRef.current = offer;
    setLocalRecoveryOfferState(offer);
  }, []);

  /** Giữ nội dung đang soạn trong trình duyệt để không mất khi tải lại trang. */
  const saveLocalCopy = useCallback(
    (submissionId: string) => {
      writeLocalDraftSnapshot({
        submissionId,
        userId: currentUserId,
        baseVersion: serverVersionRef.current,
        fields: contentRef.current.fields,
        linkValues: contentRef.current.linkValues,
        updatedAtMs: Date.now(),
      });
    },
    [currentUserId],
  );

  const clearSubmitFeedback = useCallback(() => {
    setSubmitSuccessMessage(null);
    setSubmitError(null);
  }, []);

  const syncServerClock = useCallback(() => {
    const now = serverClock.nowIso();
    setClockIso(now);
    return now;
  }, [serverClock]);

  return {
    // Mọi thứ trong `session` giữ nguyên danh tính suốt thời gian mở hồ sơ.
    session: {
      revisions,
      preflightFiles,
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
      editableRef,
      mountedRef,
      setLoadState,
      setContent,
      setServerContent,
      setSaveUiState,
      setLocalRecoveryOffer,
      setLockNotice,
      setSessionExpired,
      setServerReportedDeadlinePassed,
      setSubmitError,
      setSubmitSuccessMessage,
      setFilesChangedAfterPreflight,
      updateSubmission,
      upsertFieldLock,
      saveLocalCopy,
      clearSubmitFeedback,
      syncServerClock,
    },
    loadState,
    clockIso,
    content,
    serverContent,
    saveUiState,
    localRecoveryOffer,
    lockNotice,
    sessionExpired,
    serverReportedDeadlinePassed,
    submitError,
    submitSuccessMessage,
    filesChangedAfterPreflight,
  };
}

export type WorkspaceSession = ReturnType<typeof useWorkspaceSession>["session"];
