// Khôi phục một phiên bản cũ mà không làm mất nội dung đang soạn (API-33).
import { useCallback, useState } from "react";

import {
  extractFieldLockErrorDetails,
  extractRetryAfterSeconds,
  isSubmissionApiClientError,
  restoreSubmissionVersion,
  type SubmissionDetailResponse,
} from "@/lib/submissions/api-client";
import {
  clearLocalDraftSnapshot,
  writeLocalDraftSnapshot,
} from "@/lib/submissions/local-draft-storage";
import { buildDraftContentFromServer, type SaveUiState } from "@/lib/submissions/workspace-model";
import type { PerformSave } from "./use-draft-save";
import type { LoadVersions } from "./use-submission-versions";

import type { WorkspaceSession } from "./use-workspace-session";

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
    submissionRef,
    contentRef,
    serverVersionRef,
    editRevisionRef,
    savedRevisionRef,
    preservedRevisionRef,
    saveInFlightRef,
    restoringInFlightRef,
    pendingSubmitIdempotencyRef,
    saveUiPhaseRef,
    localRecoveryOfferRef,
    mountedRef,
    setLoadState,
    setContent,
    setServerContent,
    setSaveUiState,
    setSessionExpired,
    setServerReportedDeadlinePassed,
    setRestoreFeedback,
    clearAutosaveTimer,
    clearRateLimitTimer,
    upsertFieldLock,
  } = session;

  const [restoringVersion, setRestoringVersion] = useState<number | null>(null);

  const handleRestoreVersion = useCallback(
    async (version: number): Promise<boolean> => {
      const submission = submissionRef.current;
      if (submission === null || restoringInFlightRef.current) return false;

      restoringInFlightRef.current = true;
      clearAutosaveTimer();
      clearRateLimitTimer();
      setRestoringVersion(version);
      setRestoreFeedback(null);

      const persistCurrentDraftLocally = () => {
        writeLocalDraftSnapshot({
          submissionId: submission.submissionId,
          userId: currentUserId,
          baseVersion: serverVersionRef.current,
          fields: contentRef.current.fields,
          linkValues: contentRef.current.linkValues,
          updatedAtMs: Date.now(),
        });
      };

      const readSavePhase = (): SaveUiState["phase"] => saveUiPhaseRef.current;

      try {
        // Chờ mọi lượt tự lưu / lưu thủ công đang chạy xong trước khi quyết định có thể khôi phục hay không.
        if (saveInFlightRef.current !== null) {
          await saveInFlightRef.current;
          if (!mountedRef.current) return false;
        }

        // Bảo toàn thay đổi chưa lưu trước khi khôi phục để người dùng không mất nội dung đang gõ.
        // Chỉ cho phép bỏ qua lưu khi `editRevisionRef <= preservedRevisionRef` (máy chủ đã lưu bản nháp
        // hoặc bản `LOCAL_RECOVERY` đúng bằng revision hiện tại). Nếu người dùng đã gõ thêm sau snapshot
        // được bảo toàn (kể cả khi `AUTOSAVE` trước đó trả `VERSION_CONFLICT` hoặc `VERSION_LIMIT_REACHED`),
        // bắt buộc phải lưu thành công lên máy chủ; nếu không thì chặn gọi API-33 và giữ nguyên bản cục bộ.
        const blockedRestoreFeedback = (phase: SaveUiState["phase"]) => {
          if (phase === "conflict") {
            return {
              tone: "warning" as const,
              message:
                "Chưa thể khôi phục phiên bản vì bạn có chỉnh sửa mới hơn bản khôi phục trên máy chủ.",
              hint: "Bản khôi phục trên máy chủ chỉ lưu nội dung trước khi phát sinh xung đột. Nội dung bạn vừa sửa vẫn được giữ nguyên trên trình duyệt (kể cả khi tải lại trang).",
            };
          }
          if (phase === "version_limit_reached") {
            return {
              tone: "warning" as const,
              message:
                "Chưa thể khôi phục phiên bản khi thay đổi hiện tại chưa lưu được lên máy chủ.",
              hint: "Hồ sơ đã đạt giới hạn phiên bản nên không thể lưu mốc dự phòng trước khi khôi phục. Nội dung bạn vừa sửa vẫn được giữ nguyên trên trình duyệt (kể cả khi tải lại trang).",
            };
          }
          return {
            tone: "warning" as const,
            message: "Chưa thể lưu thay đổi hiện tại trước khi khôi phục.",
            hint: "Nội dung đang soạn vẫn được giữ nguyên trên trình duyệt. Kiểm tra lại thông báo lỗi ở vùng soạn thảo trước khi thử khôi phục lại.",
          };
        };

        if (editRevisionRef.current > preservedRevisionRef.current) {
          const currentPhase = readSavePhase();
          if (currentPhase === "conflict" || currentPhase === "version_limit_reached") {
            persistCurrentDraftLocally();
            if (mountedRef.current) {
              setRestoreFeedback(blockedRestoreFeedback(currentPhase));
            }
            return false;
          }

          const savedOk = await performSave("MANUAL");
          if (!savedOk || editRevisionRef.current > preservedRevisionRef.current) {
            persistCurrentDraftLocally();
            if (mountedRef.current) {
              setRestoreFeedback(blockedRestoreFeedback(readSavePhase()));
            }
            return false;
          }
        }

        const restoreStartRevision = editRevisionRef.current;
        const restored = await restoreSubmissionVersion(submission.submissionId, version);
        if (!mountedRef.current) return true;

        const restoredDraft = buildDraftContentFromServer(restored.fields, restored.links);
        serverVersionRef.current = restored.version;
        pendingSubmitIdempotencyRef.current = null;

        setServerContent(restoredDraft);
        setLoadState((prev) => {
          if (prev.status !== "ready") return prev;
          const updated: SubmissionDetailResponse = {
            ...prev.submission,
            status: restored.status,
            currentVersion: restored.version,
            fields: restored.fields,
            links: restored.links,
          };
          submissionRef.current = updated;
          return { ...prev, submission: updated };
        });

        // Phòng vệ lớp 2: nếu vẫn có chỉnh sửa cục bộ mới phát sinh trong lúc chờ API-33,
        // giữ nguyên nội dung người dùng vừa gõ và bản sao localStorage thay vì ghi đè.
        if (editRevisionRef.current > restoreStartRevision) {
          setSaveUiState({ phase: "dirty" });
          setRestoreFeedback({
            tone: "warning",
            message: `Phiên bản #${restored.version} đã được khôi phục trên máy chủ, nhưng chỉnh sửa mới của bạn trên trình duyệt vẫn được giữ nguyên.`,
            hint: "Kiểm tra lại nội dung đang mở rồi bấm Lưu bản thủ công hoặc Làm mới để lấy bản đã khôi phục.",
          });
          void loadVersions(submission.submissionId, 1);
          return true;
        }

        contentRef.current = restoredDraft;
        editRevisionRef.current = 0;
        savedRevisionRef.current = 0;
        preservedRevisionRef.current = 0;
        if (localRecoveryOfferRef.current === null) {
          clearLocalDraftSnapshot(currentUserId, submission.submissionId);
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
        void loadVersions(submission.submissionId, 1);
        return true;
      } catch (error) {
        if (!mountedRef.current) return false;
        if (isSubmissionApiClientError(error)) {
          if (error.errorCode === "UNAUTHENTICATED") {
            setSessionExpired(true);
          }
          if (error.errorCode === "VERSION_LIMIT_REACHED") {
            // PR #284 (T-112): chạm trần 200 bản MANUAL -> giữ nguyên bản cục bộ, hướng dẫn rõ, không xóa lịch sử.
            setRestoreFeedback({
              tone: "warning",
              message: error.message,
              hint: "Hồ sơ đã chạm giới hạn 200 bản lưu thủ công nên không thể tạo mốc khôi phục mới. Nội dung hiện tại trên trình duyệt vẫn được giữ nguyên.",
            });
            return false;
          }
          if (error.statusCode === 404 || error.errorCode === "NOT_FOUND") {
            setRestoreFeedback({
              tone: "warning",
              message: `Phiên bản #${version} không còn trong lịch sử lưu trữ.`,
              hint: "Hệ thống chỉ giữ 200 bản tự lưu gần nhất. Danh sách phiên bản đang được tải lại.",
            });
            void loadVersions(submission.submissionId, 1);
            return false;
          }
          if (error.statusCode === 429 || error.errorCode === "RATE_LIMITED") {
            const retryAfter = extractRetryAfterSeconds(error, 15);
            setRestoreFeedback({
              tone: "warning",
              message: `Thao tác khôi phục quá nhanh. Thử lại sau ${retryAfter} giây.`,
            });
            return false;
          }
          if (error.errorCode === "FIELD_LOCKED") {
            const lockDetails = extractFieldLockErrorDetails(error);
            if (lockDetails !== null) upsertFieldLock(lockDetails);
            setRestoreFeedback({
              tone: "warning",
              message: error.message,
              hint: error.hint,
            });
            return false;
          }
          if (error.errorCode === "DEADLINE_PASSED") {
            setServerReportedDeadlinePassed(true);
          }
          setRestoreFeedback({
            tone: "danger",
            message: error.message,
            hint: error.hint,
          });
          return false;
        }
        setRestoreFeedback({
          tone: "danger",
          message: "Không thể khôi phục phiên bản lúc này.",
          hint: "Thử lại sau ít giây.",
        });
        return false;
      } finally {
        restoringInFlightRef.current = false;
        if (mountedRef.current) {
          setRestoringVersion(null);
        }
      }
    },
    [
      clearAutosaveTimer,
      clearRateLimitTimer,
      contentRef,
      currentUserId,
      editRevisionRef,
      loadVersions,
      localRecoveryOfferRef,
      mountedRef,
      pendingSubmitIdempotencyRef,
      performSave,
      preservedRevisionRef,
      restoringInFlightRef,
      saveInFlightRef,
      saveUiPhaseRef,
      savedRevisionRef,
      serverVersionRef,
      setContent,
      setLoadState,
      setRestoreFeedback,
      setSaveUiState,
      setServerContent,
      setServerReportedDeadlinePassed,
      setSessionExpired,
      submissionRef,
      upsertFieldLock,
    ],
  );

  return { restoringVersion, handleRestoreVersion };
}
