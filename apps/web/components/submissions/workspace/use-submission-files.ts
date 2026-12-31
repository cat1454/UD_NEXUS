// Tải lên, tải xuống và xóa tệp dự thi (API-37, API-38, T-089).
import { useCallback, useRef, useState } from "react";

import {
  deleteSubmissionFile,
  downloadSubmissionFile,
  isSubmissionApiClientError,
  openRoundSubmission,
  uploadSubmissionFile,
  type SubmissionFileItem,
} from "@/lib/submissions/api-client";

import type { FileUiError } from "../submission-files-section";
import type { WorkspaceSession } from "./use-workspace-session";

export function useSubmissionFiles(
  session: WorkspaceSession,
  { teamId, roundId }: { readonly teamId: string; readonly roundId: string },
) {
  const {
    preflightFiles,
    submissionRef,
    editableRef,
    mountedRef,
    setSessionExpired,
    setServerReportedDeadlinePassed,
    setFilesChangedAfterPreflight,
    updateSubmission,
    clearSubmitFeedback,
  } = session;

  const [fileUploading, setFileUploading] = useState(false);
  const [uploadingFileName, setUploadingFileName] = useState<string | null>(null);
  const [filesRefreshing, setFilesRefreshing] = useState(false);
  const [downloadingFileIds, setDownloadingFileIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [fileUploadError, setFileUploadError] = useState<FileUiError | null>(null);
  const [fileUploadSuccessMessage, setFileUploadSuccessMessage] = useState<string | null>(null);
  const [fileRefreshError, setFileRefreshError] = useState<FileUiError | null>(null);
  const [fileActionErrors, setFileActionErrors] = useState<Record<string, FileUiError>>({});
  const [fileActionSuccessMessage, setFileActionSuccessMessage] = useState<string | null>(null);
  const uploadInFlightRef = useRef(false);
  const deleteInFlightRef = useRef(false);
  const downloadingIdsRef = useRef<Set<string>>(new Set());

  const resetFileFeedback = useCallback(() => {
    setFileUploadError(null);
    setFileUploadSuccessMessage(null);
    setFileRefreshError(null);
    setFileActionErrors({});
    setFileActionSuccessMessage(null);
  }, []);

  const markPreflightOutdated = useCallback(() => {
    setFilesChangedAfterPreflight(true);
    clearSubmitFeedback();
  }, [clearSubmitFeedback, setFilesChangedAfterPreflight]);

  const refreshSubmissionFilesOnly = useCallback(
    async (options?: { readonly silent?: boolean }): Promise<boolean> => {
      if (!options?.silent) {
        setFilesRefreshing(true);
        setFileRefreshError(null);
      }
      const mutationsAtStart = preflightFiles.mutationCount();
      try {
        const latest = await openRoundSubmission(teamId, roundId);
        if (!mountedRef.current) return false;
        // Bỏ qua phản hồi API-28 cũ nếu có upload/delete vừa hoàn tất trong lúc đang tải lại.
        if (preflightFiles.mutationCount() !== mutationsAtStart) return false;
        updateSubmission((current) => ({ ...current, files: latest.files }));
        setFileRefreshError(null);
        if (preflightFiles.isOutdated(latest.files)) markPreflightOutdated();
        return true;
      } catch (error) {
        if (!mountedRef.current) return false;
        if (!options?.silent) {
          if (isSubmissionApiClientError(error)) {
            if (error.errorCode === "UNAUTHENTICATED") setSessionExpired(true);
            setFileRefreshError({
              message: error.message,
              hint: error.hint,
              correlationId: error.correlationId,
            });
          } else {
            setFileRefreshError({
              message: "Không thể cập nhật trạng thái tệp đính kèm.",
              hint: "Kiểm tra kết nối mạng rồi thử lại.",
            });
          }
        }
        return false;
      } finally {
        if (!options?.silent && mountedRef.current) {
          setFilesRefreshing(false);
        }
      }
    },
    [
      markPreflightOutdated,
      mountedRef,
      preflightFiles,
      roundId,
      setSessionExpired,
      teamId,
      updateSubmission,
    ],
  );

  const handleClearFileUploadFeedback = useCallback(() => {
    setFileUploadError(null);
    setFileUploadSuccessMessage(null);
    setFileActionSuccessMessage(null);
  }, []);

  const handleClientFileValidationError = useCallback((error: FileUiError) => {
    setFileUploadError(error);
    setFileUploadSuccessMessage(null);
  }, []);

  const handleUploadFile = useCallback(
    async (file: File) => {
      const submission = submissionRef.current;
      if (submission === null || uploadInFlightRef.current || !editableRef.current) return;

      uploadInFlightRef.current = true;
      clearSubmitFeedback();
      setFileUploading(true);
      setUploadingFileName(file.name);
      setFileUploadError(null);
      setFileUploadSuccessMessage(null);
      setFileActionSuccessMessage(null);

      try {
        await uploadSubmissionFile(submission.submissionId, file);
        if (!mountedRef.current) return;

        preflightFiles.markMutated();
        if (preflightFiles.hasChecked()) markPreflightOutdated();

        const refreshed = await refreshSubmissionFilesOnly({ silent: true });
        if (!mountedRef.current) return;

        if (!refreshed) {
          setFileRefreshError({
            message: `Tệp "${file.name}" đã được tải lên nhưng chưa làm mới được danh sách.`,
            hint: "Bấm Thử lại để tải danh sách tệp mới nhất.",
          });
        }
        setFileUploadSuccessMessage(
          refreshed
            ? `Đã tải tệp "${file.name}" lên. Tệp đã đạt kiểm tra an toàn.`
            : `Đã tải tệp "${file.name}" lên, nhưng chưa làm mới được danh sách. Bấm Thử lại hoặc "Cập nhật trạng thái tệp" để xem tệp mới.`,
        );
      } catch (error) {
        if (!mountedRef.current) return;
        if (isSubmissionApiClientError(error)) {
          if (error.errorCode === "UNAUTHENTICATED") setSessionExpired(true);
          if (error.errorCode === "DEADLINE_PASSED") setServerReportedDeadlinePassed(true);
          // Mất kết nối hoặc 5xx: tệp có thể đã được ghi, nên kết quả kiểm tra trước đó không còn chắc.
          if ((error.isNetworkError || error.statusCode >= 500) && preflightFiles.hasChecked()) {
            markPreflightOutdated();
          }
          setFileUploadError({
            message: error.message,
            hint: error.hint,
            correlationId: error.correlationId,
          });
        } else {
          setFileUploadError({
            message: "Không thể tải tệp lên lúc này.",
            hint: "Kiểm tra kết nối mạng rồi thử lại. Nội dung bản nháp không bị ảnh hưởng.",
          });
        }
      } finally {
        uploadInFlightRef.current = false;
        if (mountedRef.current) {
          setFileUploading(false);
          setUploadingFileName(null);
        }
      }
    },
    [
      clearSubmitFeedback,
      editableRef,
      markPreflightOutdated,
      mountedRef,
      preflightFiles,
      refreshSubmissionFilesOnly,
      setServerReportedDeadlinePassed,
      setSessionExpired,
      submissionRef,
    ],
  );

  const handleDownloadFile = useCallback(
    async (file: SubmissionFileItem) => {
      const submission = submissionRef.current;
      if (submission === null || file.scanStatus !== "CLEAN") return;
      if (downloadingIdsRef.current.has(file.id)) return;

      downloadingIdsRef.current.add(file.id);
      setDownloadingFileIds(new Set(downloadingIdsRef.current));
      setFileActionErrors((prev) => {
        if (!prev[file.id]) return prev;
        const next = { ...prev };
        delete next[file.id];
        return next;
      });

      try {
        await downloadSubmissionFile(submission.submissionId, file.id, file.originalName);
      } catch (error) {
        if (!mountedRef.current) return;
        if (isSubmissionApiClientError(error)) {
          if (error.errorCode === "UNAUTHENTICATED") setSessionExpired(true);
          setFileActionErrors((prev) => ({
            ...prev,
            [file.id]: {
              message: error.message,
              hint: error.hint,
              correlationId: error.correlationId,
            },
          }));
          if (error.statusCode === 404) {
            void refreshSubmissionFilesOnly({ silent: true });
          }
        } else {
          setFileActionErrors((prev) => ({
            ...prev,
            [file.id]: {
              message: "Không thể tải tệp xuống lúc này.",
              hint: "Thử lại sau ít giây hoặc cập nhật trạng thái tệp.",
            },
          }));
        }
      } finally {
        downloadingIdsRef.current.delete(file.id);
        if (mountedRef.current) {
          setDownloadingFileIds(new Set(downloadingIdsRef.current));
        }
      }
    },
    [mountedRef, refreshSubmissionFilesOnly, setSessionExpired, submissionRef],
  );

  const handleDeleteFile = useCallback(
    async (file: SubmissionFileItem): Promise<boolean> => {
      const submission = submissionRef.current;
      if (submission === null || deleteInFlightRef.current || !editableRef.current) return false;

      deleteInFlightRef.current = true;
      setDeletingFileId(file.id);
      setFileUploadSuccessMessage(null);
      setFileActionSuccessMessage(null);
      setFileActionErrors((prev) => {
        if (!prev[file.id]) return prev;
        const next = { ...prev };
        delete next[file.id];
        return next;
      });

      try {
        await deleteSubmissionFile(submission.submissionId, file.id);
        if (!mountedRef.current) return true;

        preflightFiles.markMutated();
        // Xóa ngay khỏi state cục bộ sau khi máy chủ xác nhận 204 để số lượng tệp (X/5) và checklist
        // không bị lệch nếu lần đọc lại API-28 ngay sau đó gặp lỗi tạm thời.
        updateSubmission((current) => ({
          ...current,
          files: current.files.filter((item) => item.id !== file.id),
        }));
        if (preflightFiles.hasChecked()) markPreflightOutdated();

        const refreshed = await refreshSubmissionFilesOnly({ silent: true });
        if (!mountedRef.current) return true;

        if (!refreshed) {
          setFileRefreshError({
            message: `Tệp "${file.originalName}" đã được xóa nhưng chưa tải lại được danh sách.`,
            hint: "Bấm Thử lại để tải danh sách mới nhất.",
          });
          setFileActionSuccessMessage(
            `Đã xóa tệp "${file.originalName}" khỏi hồ sơ, đang tải lại danh sách.`,
          );
          return true;
        }

        setFileRefreshError(null);
        setFileActionSuccessMessage(`Đã xóa tệp "${file.originalName}" khỏi hồ sơ dự thi.`);
        return true;
      } catch (error) {
        if (!mountedRef.current) return false;
        if (isSubmissionApiClientError(error)) {
          if (error.errorCode === "UNAUTHENTICATED") setSessionExpired(true);
          if (error.errorCode === "DEADLINE_PASSED") setServerReportedDeadlinePassed(true);
          setFileActionErrors((prev) => ({
            ...prev,
            [file.id]: {
              message: error.message,
              hint: error.hint,
              correlationId: error.correlationId,
            },
          }));
          // Nếu máy chủ trả 5xx sau khi đã xóa bản ghi DB (dọn object giao Outbox/Worker), đồng bộ lại danh sách từ API-28.
          if (error.statusCode >= 500 || error.statusCode === 404) {
            void refreshSubmissionFilesOnly({ silent: true });
          }
        } else {
          setFileActionErrors((prev) => ({
            ...prev,
            [file.id]: {
              message: "Không thể xóa tệp lúc này.",
              hint: "Kiểm tra kết nối mạng rồi thử lại.",
            },
          }));
        }
        return false;
      } finally {
        deleteInFlightRef.current = false;
        if (mountedRef.current) {
          setDeletingFileId(null);
        }
      }
    },
    [
      editableRef,
      markPreflightOutdated,
      mountedRef,
      preflightFiles,
      refreshSubmissionFilesOnly,
      setServerReportedDeadlinePassed,
      setSessionExpired,
      submissionRef,
      updateSubmission,
    ],
  );

  /** Đọc thẳng từ ref để lần xác nhận nộp cuối cùng thấy đúng trạng thái, không chờ render. */
  const isFileChangePending = useCallback(
    () => uploadInFlightRef.current || deleteInFlightRef.current,
    [],
  );

  return {
    isFileChangePending,
    fileState: {
      uploading: fileUploading,
      uploadingFileName,
      refreshing: filesRefreshing,
      downloadingFileIds,
      deletingFileId,
      uploadError: fileUploadError,
      uploadSuccessMessage: fileUploadSuccessMessage,
      refreshError: fileRefreshError,
      fileActionErrors,
      fileActionSuccessMessage,
    },
    resetFileFeedback,
    refreshSubmissionFilesOnly,
    handleClearFileUploadFeedback,
    handleClientFileValidationError,
    handleUploadFile,
    handleDownloadFile,
    handleDeleteFile,
  };
}
