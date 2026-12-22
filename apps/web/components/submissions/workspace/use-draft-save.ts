// Soạn, tự lưu và lưu thủ công bản nháp (API-29), kèm bản sao cục bộ trên trình duyệt.
import { useCallback, useEffect, useRef } from "react";

import {
  extractFieldLockErrorDetails,
  extractRetryAfterSeconds,
  extractVersionConflictDetails,
  isSubmissionApiClientError,
  saveSubmissionDraft,
  type SubmissionDetailResponse,
} from "@/lib/submissions/api-client";
import {
  clearLocalDraftSnapshot,
  computeCrossTabAutosaveWaitMs,
  markCrossTabAutosaveSent,
  writeLocalDraftSnapshot,
  type LocalDraftSnapshot,
} from "@/lib/submissions/local-draft-storage";
import {
  getFieldDisplayLabel,
  serializeDraftForApi,
  type DraftEditorContent,
} from "@/lib/submissions/workspace-model";
import type { LoadVersions } from "./use-submission-versions";

import type { WorkspaceSession } from "./use-workspace-session";

interface DraftSaveOptions {
  readonly currentUserId: string;
  readonly autosaveDebounceMs: number;
  readonly editable: boolean;
  readonly localRecoveryOffer: LocalDraftSnapshot | null;
  readonly loadVersions: LoadVersions;
}

export function useDraftSave(
  session: WorkspaceSession,
  {
    currentUserId,
    autosaveDebounceMs,
    editable,
    localRecoveryOffer,
    loadVersions,
  }: DraftSaveOptions,
) {
  const {
    submissionRef,
    contentRef,
    serverVersionRef,
    editRevisionRef,
    savedRevisionRef,
    preservedRevisionRef,
    saveInFlightRef,
    restoringInFlightRef,
    pendingSubmitIdempotencyRef,
    autosaveTimerRef,
    rateLimitTimerRef,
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
    clearAutosaveTimer,
    clearRateLimitTimer,
    upsertFieldLock,
  } = session;

  const saveSeqRef = useRef(0);
  const latestAppliedSaveSeqRef = useRef(0);

  useEffect(() => {
    editableRef.current = editable;
  }, [editable, editableRef]);

  const scheduleAutosaveRef = useRef<(delayOverrideMs?: number) => void>(() => undefined);
  const performSaveRef = useRef<(mode: "AUTOSAVE" | "MANUAL") => Promise<boolean>>(() =>
    Promise.resolve(false),
  );

  const performSave = useCallback(
    async (mode: "AUTOSAVE" | "MANUAL"): Promise<boolean> => {
      const submission = submissionRef.current;
      if (submission === null || !editableRef.current) return false;

      // Chờ lượt lưu đang chạy xong trước khi lưu tiếp (chống race condition khi bấm Lưu thủ công/Nộp bài).
      if (saveInFlightRef.current !== null) {
        const previousOk = await saveInFlightRef.current;
        if (mode === "AUTOSAVE") return previousOk;
        if (!previousOk && saveUiPhaseRef.current === "conflict") return false;
      }

      clearAutosaveTimer();
      clearRateLimitTimer();

      const currentSnapshot = contentRef.current;
      const serialized = serializeDraftForApi(currentSnapshot);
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

      const sentRevision = editRevisionRef.current;
      const sentBaseVersion = serverVersionRef.current;
      const seq = saveSeqRef.current + 1;
      saveSeqRef.current = seq;

      setSaveUiState({ phase: "saving", mode });
      setLockNotice(null);

      if (mode === "AUTOSAVE") {
        markCrossTabAutosaveSent(currentUserId);
      }

      let activePromise: Promise<boolean> | null = null;
      const runSave = async (): Promise<boolean> => {
        try {
          const response = await saveSubmissionDraft(submission.submissionId, {
            baseVersion: sentBaseVersion,
            fields: serialized.fields,
            links: serialized.links,
            source: mode,
          });

          if (!mountedRef.current) return true;
          // Chặn phản hồi cũ đến trễ ghi đè phiên bản mới hơn.
          if (seq < latestAppliedSaveSeqRef.current) return true;
          latestAppliedSaveSeqRef.current = seq;

          const nextVersion = Math.max(serverVersionRef.current, response.version);
          serverVersionRef.current = nextVersion;
          setServerContent(currentSnapshot);
          savedRevisionRef.current = Math.max(savedRevisionRef.current, sentRevision);
          preservedRevisionRef.current = Math.max(preservedRevisionRef.current, sentRevision);

          setLoadState((prev) => {
            if (prev.status !== "ready") return prev;
            const updated: SubmissionDetailResponse = {
              ...prev.submission,
              currentVersion: nextVersion,
              fields: serialized.fields,
            };
            submissionRef.current = updated;
            return { ...prev, submission: updated };
          });

          if (editRevisionRef.current > sentRevision) {
            // Người dùng đã gõ thêm trong lúc request đang gửi: tuyệt đối không ghi đè ô nhập, xếp lịch tự lưu tiếp.
            setSaveUiState({ phase: "dirty" });
            scheduleAutosaveRef.current();
          } else {
            clearLocalDraftSnapshot(currentUserId, submission.submissionId);
            setSaveUiState({
              phase: "saved",
              savedAtIso: new Date().toISOString(),
              version: nextVersion,
            });
            void loadVersions(submission.submissionId, 1);
          }
          return true;
        } catch (error) {
          if (!mountedRef.current) return false;
          if (seq < latestAppliedSaveSeqRef.current) return false;

          if (!isSubmissionApiClientError(error)) {
            setSaveUiState({
              phase: "error",
              message: "Không thể lưu bản nháp lúc này.",
              hint: "Bản nháp đã được giữ cục bộ trên trình duyệt. Thử lại sau ít giây.",
            });
            return false;
          }

          if (error.errorCode === "UNAUTHENTICATED") {
            setSessionExpired(true);
            setSaveUiState({
              phase: "error",
              message: error.message,
              hint: "Đăng nhập lại để đồng bộ; nội dung của bạn vẫn được giữ cục bộ trên trình duyệt.",
            });
            return false;
          }

          if (error.errorCode === "RATE_LIMITED" || error.statusCode === 429) {
            const retryAfter = extractRetryAfterSeconds(error, 10);
            setSaveUiState({ phase: "rate_limited", retryAfterSeconds: retryAfter });

            let remaining = retryAfter;
            clearRateLimitTimer();
            rateLimitTimerRef.current = setInterval(() => {
              remaining -= 1;
              if (!mountedRef.current) {
                clearRateLimitTimer();
                return;
              }
              if (remaining <= 0) {
                clearRateLimitTimer();
                if (
                  editRevisionRef.current > savedRevisionRef.current &&
                  saveUiPhaseRef.current === "rate_limited"
                ) {
                  void performSaveRef.current("AUTOSAVE");
                }
              } else {
                setSaveUiState({ phase: "rate_limited", retryAfterSeconds: remaining });
              }
            }, 1000);
            return false;
          }

          if (error.statusCode === 413 || error.errorCode === "PAYLOAD_TOO_LARGE") {
            setSaveUiState({
              phase: "payload_too_large",
              message: error.message,
            });
            return false;
          }

          if (error.errorCode === "VERSION_LIMIT_REACHED") {
            // PR #284 (T-112): chạm trần 50 LOCAL_RECOVERY hoặc 200 MANUAL -> tuyệt đối giữ bản cục bộ mới nhất,
            // không ghi đè bằng snapshot cũ khi đang gửi và không xóa localStorage.
            writeLocalDraftSnapshot({
              submissionId: submission.submissionId,
              userId: currentUserId,
              baseVersion: serverVersionRef.current,
              fields: contentRef.current.fields,
              linkValues: contentRef.current.linkValues,
              updatedAtMs: Date.now(),
            });
            saveUiPhaseRef.current = "version_limit_reached";
            setSaveUiState({
              phase: "version_limit_reached",
              message: error.message,
              hint: error.hint,
            });
            return false;
          }

          if (error.errorCode === "VERSION_CONFLICT") {
            const details = extractVersionConflictDetails(error);
            const currentVersion = details?.currentVersion ?? serverVersionRef.current;
            const recoveryVersion = details?.recoveryVersion ?? currentVersion + 1;
            if (details !== null) {
              // Máy chủ chỉ bảo toàn snapshot đã gửi ở `sentRevision` vào `recoveryVersion`,
              // không bao gồm các chỉnh sửa mới hơn người dùng gõ trong lúc request đang chờ phản hồi.
              preservedRevisionRef.current = Math.max(preservedRevisionRef.current, sentRevision);
            }
            if (editRevisionRef.current > preservedRevisionRef.current) {
              writeLocalDraftSnapshot({
                submissionId: submission.submissionId,
                userId: currentUserId,
                baseVersion: serverVersionRef.current,
                fields: contentRef.current.fields,
                linkValues: contentRef.current.linkValues,
                updatedAtMs: Date.now(),
              });
            }
            saveUiPhaseRef.current = "conflict";
            setSaveUiState({
              phase: "conflict",
              currentVersion,
              recoveryVersion,
            });
            void loadVersions(submission.submissionId, 1);
            return false;
          }

          if (error.errorCode === "FIELD_LOCKED") {
            const lockDetails = extractFieldLockErrorDetails(error);
            if (lockDetails !== null) {
              upsertFieldLock(lockDetails);
              setLockNotice(
                `Không thể lưu vì trường "${getFieldDisplayLabel(lockDetails.fieldKey)}" đang được ${lockDetails.lockedBy} chỉnh sửa. Chờ khóa hết hạn (tối đa 60 giây) rồi thử lại.`,
              );
            }
            setSaveUiState({
              phase: "error",
              message: error.message,
              hint: error.hint,
            });
            return false;
          }

          if (error.errorCode === "DEADLINE_PASSED") {
            setServerReportedDeadlinePassed(true);
            setSaveUiState({
              phase: "error",
              message: error.message,
              hint: error.hint,
            });
            return false;
          }

          if (error.isNetworkError || (typeof navigator !== "undefined" && !navigator.onLine)) {
            setSaveUiState({ phase: "offline" });
            return false;
          }

          setSaveUiState({
            phase: "error",
            message: error.message,
            hint: error.hint,
          });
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
      clearAutosaveTimer,
      clearRateLimitTimer,
      contentRef,
      currentUserId,
      editRevisionRef,
      editableRef,
      loadVersions,
      mountedRef,
      preservedRevisionRef,
      rateLimitTimerRef,
      saveInFlightRef,
      saveUiPhaseRef,
      savedRevisionRef,
      serverVersionRef,
      setLoadState,
      setLockNotice,
      setSaveUiState,
      setServerContent,
      setServerReportedDeadlinePassed,
      setSessionExpired,
      submissionRef,
      upsertFieldLock,
    ],
  );

  useEffect(() => {
    performSaveRef.current = performSave;
  }, [performSave]);

  const scheduleAutosave = useCallback(
    (delayOverrideMs?: number) => {
      clearAutosaveTimer();
      if (!editableRef.current) return;
      if (
        saveUiPhaseRef.current === "conflict" ||
        saveUiPhaseRef.current === "version_limit_reached"
      ) {
        return;
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSaveUiState({ phase: "offline" });
        return;
      }
      const crossTabWait = computeCrossTabAutosaveWaitMs(currentUserId);
      const delay = Math.max(delayOverrideMs ?? autosaveDebounceMs, crossTabWait);
      autosaveTimerRef.current = setTimeout(() => {
        autosaveTimerRef.current = null;
        if (
          mountedRef.current &&
          editRevisionRef.current > savedRevisionRef.current &&
          saveUiPhaseRef.current !== "conflict" &&
          saveUiPhaseRef.current !== "version_limit_reached"
        ) {
          void performSave("AUTOSAVE");
        }
      }, delay);
    },
    [
      autosaveDebounceMs,
      autosaveTimerRef,
      clearAutosaveTimer,
      currentUserId,
      editRevisionRef,
      editableRef,
      mountedRef,
      performSave,
      saveUiPhaseRef,
      savedRevisionRef,
      setSaveUiState,
    ],
  );

  useEffect(() => {
    scheduleAutosaveRef.current = scheduleAutosave;
  }, [scheduleAutosave]);

  const applyLocalEdit = useCallback(
    (nextContent: DraftEditorContent) => {
      if (restoringInFlightRef.current) return;
      contentRef.current = nextContent;
      setContent(nextContent);
      editRevisionRef.current += 1;
      pendingSubmitIdempotencyRef.current = null;
      localRecoveryOfferRef.current = null;
      setLocalRecoveryOffer(null);
      setSubmitSuccessMessage(null);
      setSubmitError(null);

      const submission = submissionRef.current;
      if (submission !== null) {
        writeLocalDraftSnapshot({
          submissionId: submission.submissionId,
          userId: currentUserId,
          baseVersion: serverVersionRef.current,
          fields: nextContent.fields,
          linkValues: nextContent.linkValues,
          updatedAtMs: Date.now(),
        });
      }

      if (
        saveUiPhaseRef.current === "conflict" ||
        saveUiPhaseRef.current === "version_limit_reached"
      ) {
        return;
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSaveUiState({ phase: "offline" });
        return;
      }

      if (saveUiPhaseRef.current !== "rate_limited") {
        setSaveUiState({ phase: "dirty" });
        scheduleAutosave();
      }
    },
    [
      contentRef,
      currentUserId,
      editRevisionRef,
      localRecoveryOfferRef,
      pendingSubmitIdempotencyRef,
      restoringInFlightRef,
      saveUiPhaseRef,
      scheduleAutosave,
      serverVersionRef,
      setContent,
      setLocalRecoveryOffer,
      setSaveUiState,
      setSubmitError,
      setSubmitSuccessMessage,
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
    localRecoveryOfferRef.current = null;
    applyLocalEdit({
      fields: { ...contentRef.current.fields, ...localRecoveryOffer.fields },
      linkValues: { ...contentRef.current.linkValues, ...localRecoveryOffer.linkValues },
    });
    setLocalRecoveryOffer(null);
  }, [
    applyLocalEdit,
    contentRef,
    localRecoveryOffer,
    localRecoveryOfferRef,
    setLocalRecoveryOffer,
  ]);

  const handleDiscardLocalOffer = useCallback(() => {
    const submission = submissionRef.current;
    if (submission !== null) {
      clearLocalDraftSnapshot(currentUserId, submission.submissionId);
    }
    localRecoveryOfferRef.current = null;
    setLocalRecoveryOffer(null);
  }, [currentUserId, localRecoveryOfferRef, setLocalRecoveryOffer, submissionRef]);

  return {
    performSave,
    handleFieldChange,
    handleLinkChange,
    handleRestoreLocalOffer,
    handleDiscardLocalOffer,
  };
}

export type PerformSave = ReturnType<typeof useDraftSave>["performSave"];
