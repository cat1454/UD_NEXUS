// Khóa trường khi soạn bài: giữ, gia hạn và nhả khóa (API-30, API-31).
import { useCallback, useRef, useState } from "react";

import {
  acquireSubmissionFieldLock,
  createIdempotencyKey,
  extractFieldLockErrorDetails,
  isSubmissionApiClientError,
  releaseSubmissionFieldLock,
} from "@/lib/submissions/api-client";
import { getFieldDisplayLabel } from "@/lib/submissions/workspace-model";
import { SUBMISSION_FIELD_LOCK_HEARTBEAT_SECONDS } from "@ud-nexus/core";

import { createInterval } from "./single-timer";
import type { WorkspaceSession } from "./use-workspace-session";

export function useFieldLocks(session: WorkspaceSession, currentUserId: string) {
  const {
    submissionRef,
    editableRef,
    mountedRef,
    setLockNotice,
    setSessionExpired,
    setServerReportedDeadlinePassed,
    updateSubmission,
    upsertFieldLock,
  } = session;

  const [activeOwnLockField, setActiveOwnLockField] = useState<string | null>(null);
  const [heartbeat] = useState(createInterval);
  const activeOwnLockFieldRef = useRef<string | null>(null);
  const editorTabIdRef = useRef<string | null>(null);
  const focusedFieldRef = useRef<string | null>(null);

  const getEditorTabId = useCallback((): string => {
    editorTabIdRef.current ??= createIdempotencyKey();
    return editorTabIdRef.current;
  }, []);

  const releaseOwnLock = useCallback(
    async (fieldKey: string, keepalive = false) => {
      const submission = submissionRef.current;
      heartbeat.clear();
      if (activeOwnLockFieldRef.current === fieldKey) {
        activeOwnLockFieldRef.current = null;
        if (!keepalive && mountedRef.current) {
          setActiveOwnLockField(null);
        }
      }
      if (submission === null) return;
      if (!keepalive && mountedRef.current) {
        updateSubmission((current) => ({
          ...current,
          fieldLocks: current.fieldLocks.filter((item) => item.fieldKey !== fieldKey),
        }));
      }
      try {
        await releaseSubmissionFieldLock(submission.submissionId, fieldKey, {
          keepalive,
          editorId: getEditorTabId(),
        });
      } catch {
        // Bỏ qua 404 (khóa đã hết hạn tự động) hoặc lỗi mạng lúc đóng trang.
      }
    },
    [getEditorTabId, heartbeat, mountedRef, submissionRef, updateSubmission],
  );

  /** Nhả khóa đang giữ khi đóng hoặc rời trang; request vẫn được gửi sau khi trang đóng. */
  const releaseHeldLock = useCallback(() => {
    const heldField = activeOwnLockFieldRef.current;
    if (heldField !== null) void releaseOwnLock(heldField, true);
  }, [releaseOwnLock]);

  const handleFieldFocus = useCallback(
    (fieldKey: string) => {
      const submission = submissionRef.current;
      if (submission === null || !editableRef.current) return;

      const existingForeign = submission.fieldLocks.find(
        (lock) => lock.fieldKey === fieldKey && lock.lockedByUserId !== currentUserId,
      );
      if (existingForeign !== undefined) {
        setLockNotice(
          `Trường "${getFieldDisplayLabel(fieldKey)}" đang được ${existingForeign.lockedBy} chỉnh sửa. Chờ thành viên hoàn tất hoặc hết hạn khóa 60 giây rồi bấm "Làm mới".`,
        );
        return;
      }

      focusedFieldRef.current = fieldKey;
      const previousOwn = activeOwnLockFieldRef.current;
      if (previousOwn === fieldKey) return;

      async function acquireLock() {
        if (previousOwn !== null) {
          await releaseOwnLock(previousOwn);
        }
        if (
          !mountedRef.current ||
          submissionRef.current === null ||
          focusedFieldRef.current !== fieldKey
        ) {
          return;
        }

        try {
          const editorId = getEditorTabId();
          const result = await acquireSubmissionFieldLock(
            submissionRef.current.submissionId,
            fieldKey,
            { editorId },
          );
          if (!mountedRef.current) return;
          if (focusedFieldRef.current !== fieldKey) {
            // Focus đã rời khỏi ô trong lúc POST /field-locks đang chạy: nhả khóa ngay để không để lại nhãn cũ.
            void releaseSubmissionFieldLock(submissionRef.current.submissionId, fieldKey, {
              editorId,
            }).catch(() => undefined);
            return;
          }
          activeOwnLockFieldRef.current = fieldKey;
          setActiveOwnLockField(fieldKey);
          setLockNotice(null);
          upsertFieldLock({
            fieldKey,
            lockedByUserId: currentUserId,
            lockedBy: "Bạn",
            expiresAt: result.expiresAt,
          });

          heartbeat.start(() => {
            if (!mountedRef.current || activeOwnLockFieldRef.current !== fieldKey) {
              heartbeat.clear();
              return;
            }
            const currentSub = submissionRef.current;
            if (currentSub === null) return;
            void acquireSubmissionFieldLock(currentSub.submissionId, fieldKey, { editorId })
              .then((renewed) => {
                if (!mountedRef.current) return;
                upsertFieldLock({
                  fieldKey,
                  lockedByUserId: currentUserId,
                  lockedBy: "Bạn",
                  expiresAt: renewed.expiresAt,
                });
              })
              .catch((err: unknown) => {
                if (!mountedRef.current) return;
                if (isSubmissionApiClientError(err) && err.errorCode === "FIELD_LOCKED") {
                  heartbeat.clear();
                  activeOwnLockFieldRef.current = null;
                  setActiveOwnLockField(null);
                  const details = extractFieldLockErrorDetails(err);
                  if (details !== null) {
                    upsertFieldLock(details);
                    setLockNotice(
                      `Khóa trường "${getFieldDisplayLabel(fieldKey)}" đã chuyển sang ${details.lockedBy}.`,
                    );
                  }
                }
              });
          }, SUBMISSION_FIELD_LOCK_HEARTBEAT_SECONDS * 1000);
        } catch (error) {
          if (!mountedRef.current) return;
          if (isSubmissionApiClientError(error)) {
            if (error.errorCode === "FIELD_LOCKED") {
              const details = extractFieldLockErrorDetails(error);
              if (details !== null) {
                upsertFieldLock(details);
                setLockNotice(
                  `Trường "${getFieldDisplayLabel(fieldKey)}" đang được ${details.lockedBy} chỉnh sửa. Chờ khóa hết hạn (tối đa 60 giây) hoặc chọn mục khác để soạn.`,
                );
              }
              return;
            }
            if (error.errorCode === "DEADLINE_PASSED") {
              setServerReportedDeadlinePassed(true);
              setLockNotice(error.message);
              return;
            }
            if (error.errorCode === "UNAUTHENTICATED") {
              setSessionExpired(true);
              return;
            }
            setLockNotice(
              `Không giữ được khóa trường "${getFieldDisplayLabel(fieldKey)}": ${error.message}`,
            );
          }
        }
      }

      void acquireLock();
    },
    [
      currentUserId,
      editableRef,
      getEditorTabId,
      heartbeat,
      mountedRef,
      releaseOwnLock,
      setLockNotice,
      setServerReportedDeadlinePassed,
      setSessionExpired,
      submissionRef,
      upsertFieldLock,
    ],
  );

  const handleFieldBlur = useCallback(
    (fieldKey: string) => {
      if (focusedFieldRef.current === fieldKey) {
        focusedFieldRef.current = null;
      }
      if (activeOwnLockFieldRef.current === fieldKey) {
        void releaseOwnLock(fieldKey);
      }
    },
    [releaseOwnLock],
  );

  return { activeOwnLockField, releaseHeldLock, handleFieldFocus, handleFieldBlur };
}
