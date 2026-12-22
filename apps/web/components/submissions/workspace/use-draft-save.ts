// Tự lưu và lưu thủ công bản nháp lên máy chủ (API-29).
import { useCallback, useEffect, useRef } from "react";

import { saveSubmissionDraft } from "@/lib/submissions/api-client";
import {
  clearLocalDraftSnapshot,
  computeCrossTabAutosaveWaitMs,
  markCrossTabAutosaveSent,
} from "@/lib/submissions/local-draft-storage";
import { serializeDraftForApi, type DraftEditorContent } from "@/lib/submissions/workspace-model";

import { resolveSaveFailure } from "./save-failure";
import type { LoadVersions } from "./use-submission-versions";
import type { WorkspaceSession } from "./use-workspace-session";

type SaveMode = "AUTOSAVE" | "MANUAL";

interface DraftSaveOptions {
  readonly currentUserId: string;
  readonly autosaveDebounceMs: number;
  readonly editable: boolean;
  readonly loadVersions: LoadVersions;
}

/** Nội dung của một lượt lưu, chụp tại thời điểm gửi. */
interface SentDraft {
  readonly submissionId: string;
  readonly revision: number;
  readonly content: DraftEditorContent;
  readonly fields: Record<string, string>;
}

export function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && !navigator.onLine;
}

export function useDraftSave(
  session: WorkspaceSession,
  { currentUserId, autosaveDebounceMs, editable, loadVersions }: DraftSaveOptions,
) {
  const {
    revisions,
    autosaveTimer,
    rateLimitTimer,
    submissionRef,
    contentRef,
    serverVersionRef,
    saveInFlightRef,
    saveUiPhaseRef,
    editableRef,
    mountedRef,
    setServerContent,
    setSaveUiState,
    setLockNotice,
    setSessionExpired,
    setServerReportedDeadlinePassed,
    updateSubmission,
    upsertFieldLock,
    saveLocalCopy,
  } = session;

  const saveSeqRef = useRef(0);
  const latestAppliedSaveSeqRef = useRef(0);

  useEffect(() => {
    editableRef.current = editable;
  }, [editable, editableRef]);

  const scheduleAutosaveRef = useRef<(delayOverrideMs?: number) => void>(() => undefined);
  const performSaveRef = useRef<(mode: SaveMode) => Promise<boolean>>(() => Promise.resolve(false));

  const applySaveSuccess = useCallback(
    (sent: SentDraft, savedVersion: number) => {
      const nextVersion = Math.max(serverVersionRef.current, savedVersion);
      serverVersionRef.current = nextVersion;
      setServerContent(sent.content);
      revisions.markSaved(sent.revision);
      updateSubmission((current) => ({
        ...current,
        currentVersion: nextVersion,
        fields: sent.fields,
      }));

      if (revisions.isEditedSince(sent.revision)) {
        // Người dùng đã gõ thêm trong lúc request đang gửi: tuyệt đối không ghi đè ô nhập, xếp lịch tự lưu tiếp.
        setSaveUiState({ phase: "dirty" });
        scheduleAutosaveRef.current();
        return;
      }
      clearLocalDraftSnapshot(currentUserId, sent.submissionId);
      setSaveUiState({
        phase: "saved",
        savedAtIso: new Date().toISOString(),
        version: nextVersion,
      });
      void loadVersions(sent.submissionId, 1);
    },
    [
      currentUserId,
      loadVersions,
      revisions,
      serverVersionRef,
      setSaveUiState,
      setServerContent,
      updateSubmission,
    ],
  );

  /** Đếm ngược thời gian máy chủ yêu cầu chờ, hết giờ thì tự lưu lại nếu còn thay đổi. */
  const startRateLimitCountdown = useCallback(
    (retryAfterSeconds: number) => {
      let remaining = retryAfterSeconds;
      rateLimitTimer.start(() => {
        remaining -= 1;
        if (!mountedRef.current) {
          rateLimitTimer.clear();
          return;
        }
        if (remaining > 0) {
          setSaveUiState({ phase: "rate_limited", retryAfterSeconds: remaining });
          return;
        }
        rateLimitTimer.clear();
        if (revisions.hasUnsaved() && saveUiPhaseRef.current === "rate_limited") {
          void performSaveRef.current("AUTOSAVE");
        }
      }, 1000);
    },
    [mountedRef, rateLimitTimer, revisions, saveUiPhaseRef, setSaveUiState],
  );

  const applySaveFailure = useCallback(
    (sent: SentDraft, error: unknown) => {
      const failure = resolveSaveFailure(error, {
        serverVersion: serverVersionRef.current,
        isOffline: isBrowserOffline(),
      });
      setSaveUiState(failure.uiState);

      switch (failure.kind) {
        case "session_expired":
          setSessionExpired(true);
          break;
        case "deadline_passed":
          setServerReportedDeadlinePassed(true);
          break;
        case "rate_limited":
          startRateLimitCountdown(failure.retryAfterSeconds);
          break;
        case "version_limit_reached":
          // PR #284 (T-112): chạm trần 50 LOCAL_RECOVERY hoặc 200 MANUAL -> giữ bản cục bộ mới nhất,
          // không ghi đè bằng nội dung cũ đã gửi và không xóa localStorage.
          saveLocalCopy(sent.submissionId);
          saveUiPhaseRef.current = "version_limit_reached";
          break;
        case "conflict":
          // Máy chủ chỉ bảo toàn nội dung đã gửi, không gồm chỉnh sửa mới hơn gõ trong lúc chờ phản hồi.
          if (failure.snapshotPreserved) revisions.markPreserved(sent.revision);
          if (revisions.hasUnpreserved()) saveLocalCopy(sent.submissionId);
          saveUiPhaseRef.current = "conflict";
          void loadVersions(sent.submissionId, 1);
          break;
        case "field_locked":
          if (failure.lock !== null) {
            upsertFieldLock(failure.lock);
            setLockNotice(failure.notice);
          }
          break;
        case "message":
          break;
      }
    },
    [
      loadVersions,
      revisions,
      saveLocalCopy,
      saveUiPhaseRef,
      serverVersionRef,
      setLockNotice,
      setSaveUiState,
      setServerReportedDeadlinePassed,
      setSessionExpired,
      startRateLimitCountdown,
      upsertFieldLock,
    ],
  );

  const performSave = useCallback(
    async (mode: SaveMode): Promise<boolean> => {
      const submission = submissionRef.current;
      if (submission === null || !editableRef.current) return false;

      // Chờ lượt lưu đang chạy xong trước khi lưu tiếp (chống race condition khi bấm Lưu thủ công/Nộp bài).
      if (saveInFlightRef.current !== null) {
        const previousOk = await saveInFlightRef.current;
        if (mode === "AUTOSAVE") return previousOk;
        if (!previousOk && saveUiPhaseRef.current === "conflict") return false;
      }

      autosaveTimer.clear();
      rateLimitTimer.clear();

      const content = contentRef.current;
      const serialized = serializeDraftForApi(content);
      if (Object.keys(serialized.linkErrors).length > 0) {
        setSaveUiState({
          phase: "error",
          message: "Có đường dẫn chưa đúng định dạng https:// nên chưa thể lưu lên máy chủ.",
          hint: "Sửa lại các ô đường dẫn được đánh dấu lỗi rồi lưu lại.",
        });
        return false;
      }

      if (mode === "AUTOSAVE") {
        const crossTabWait = computeCrossTabAutosaveWaitMs(currentUserId);
        if (crossTabWait > 0) {
          scheduleAutosaveRef.current(crossTabWait);
          return false;
        }
      }

      const sent: SentDraft = {
        submissionId: submission.submissionId,
        revision: revisions.latest(),
        content,
        fields: serialized.fields,
      };
      const baseVersion = serverVersionRef.current;
      const seq = saveSeqRef.current + 1;
      saveSeqRef.current = seq;

      setSaveUiState({ phase: "saving", mode });
      setLockNotice(null);
      if (mode === "AUTOSAVE") markCrossTabAutosaveSent(currentUserId);

      let activePromise: Promise<boolean> | null = null;
      const runSave = async (): Promise<boolean> => {
        try {
          const response = await saveSubmissionDraft(sent.submissionId, {
            baseVersion,
            fields: serialized.fields,
            links: serialized.links,
            source: mode,
          });
          // Chặn phản hồi cũ đến trễ ghi đè phiên bản mới hơn.
          if (!mountedRef.current || seq < latestAppliedSaveSeqRef.current) return true;
          latestAppliedSaveSeqRef.current = seq;
          applySaveSuccess(sent, response.version);
          return true;
        } catch (error) {
          if (!mountedRef.current || seq < latestAppliedSaveSeqRef.current) return false;
          applySaveFailure(sent, error);
          return false;
        } finally {
          if (saveInFlightRef.current === activePromise) {
            saveInFlightRef.current = null;
          }
        }
      };

      activePromise = runSave();
      saveInFlightRef.current = activePromise;
      return activePromise;
    },
    [
      applySaveFailure,
      applySaveSuccess,
      autosaveTimer,
      contentRef,
      currentUserId,
      editableRef,
      mountedRef,
      rateLimitTimer,
      revisions,
      saveInFlightRef,
      saveUiPhaseRef,
      serverVersionRef,
      setLockNotice,
      setSaveUiState,
      submissionRef,
    ],
  );

  useEffect(() => {
    performSaveRef.current = performSave;
  }, [performSave]);

  const scheduleAutosave = useCallback(
    (delayOverrideMs?: number) => {
      const isSaveBlocked = () =>
        saveUiPhaseRef.current === "conflict" || saveUiPhaseRef.current === "version_limit_reached";

      autosaveTimer.clear();
      if (!editableRef.current || isSaveBlocked()) return;
      if (isBrowserOffline()) {
        setSaveUiState({ phase: "offline" });
        return;
      }
      const crossTabWait = computeCrossTabAutosaveWaitMs(currentUserId);
      const delay = Math.max(delayOverrideMs ?? autosaveDebounceMs, crossTabWait);
      autosaveTimer.start(() => {
        if (mountedRef.current && revisions.hasUnsaved() && !isSaveBlocked()) {
          void performSave("AUTOSAVE");
        }
      }, delay);
    },
    [
      autosaveDebounceMs,
      autosaveTimer,
      currentUserId,
      editableRef,
      mountedRef,
      performSave,
      revisions,
      saveUiPhaseRef,
      setSaveUiState,
    ],
  );

  useEffect(() => {
    scheduleAutosaveRef.current = scheduleAutosave;
  }, [scheduleAutosave]);

  return { performSave, scheduleAutosave };
}

type DraftSave = ReturnType<typeof useDraftSave>;
export type PerformSave = DraftSave["performSave"];
export type ScheduleAutosave = DraftSave["scheduleAutosave"];
