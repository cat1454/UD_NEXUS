// Kiểm tra tiền nộp (API-34) và nộp bài chính thức (API-35).
import { useCallback, useRef, useState } from "react";

import {
  createIdempotencyKey,
  extractPreflightFailureChecks,
  extractPreflightFailureLinks,
  isSubmissionApiClientError,
  openRoundSubmission,
  runSubmissionPreflight,
  submitSubmissionOfficial,
  type PreflightLinkStatusItem,
  type SubmissionPreflightResponse,
} from "@/lib/submissions/api-client";
import { formatVietnamDateTime } from "@/lib/submissions/workspace-model";
import type { WorkspaceError } from "./types";
import type { PerformSave } from "./use-draft-save";
import type { LoadVersions } from "./use-submission-versions";

import type { WorkspaceSession } from "./use-workspace-session";

interface PreflightSubmitOptions {
  readonly teamId: string;
  readonly roundId: string;
  readonly performSave: PerformSave;
  readonly loadVersions: LoadVersions;
  /** Tệp đang tải lên hoặc đang xóa: bộ tệp chưa xác định nên chưa kiểm tra và chưa nộp. */
  readonly isFileChangePending: () => boolean;
}

export function usePreflightSubmit(
  session: WorkspaceSession,
  { teamId, roundId, performSave, loadVersions, isFileChangePending }: PreflightSubmitOptions,
) {
  const {
    revisions,
    preflightFiles,
    submissionRef,
    serverVersionRef,
    saveInFlightRef,
    pendingSubmitIdempotencyRef,
    editableRef,
    mountedRef,
    setSessionExpired,
    setServerReportedDeadlinePassed,
    setSubmitError,
    setSubmitSuccessMessage,
    setFilesChangedAfterPreflight,
    updateSubmission,
    clearSubmitFeedback,
  } = session;

  const [preflightResult, setPreflightResult] = useState<SubmissionPreflightResponse | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightError, setPreflightError] = useState<WorkspaceError | null>(null);
  const [submitLoading, setSubmitLoading] = useState(false);
  const submitInFlightRef = useRef(false);

  const resetPreflightFeedback = useCallback(() => {
    setPreflightError(null);
    setSubmitError(null);
  }, [setSubmitError]);

  const syncSubmissionLinks = useCallback(
    (updates: readonly PreflightLinkStatusItem[]) => {
      if (updates.length === 0) return;
      const statusMap = new Map(updates.map((item) => [item.id, item]));
      const currentLinks = submissionRef.current?.links ?? [];
      const knownIds = new Set(currentLinks.map((link) => link.id));
      const hasUnknownLinkId = updates.some((item) => !knownIds.has(item.id));

      updateSubmission((current) => ({
        ...current,
        links: current.links.map((link) => {
          const match = statusMap.get(link.id);
          return match
            ? {
                ...link,
                checkStatus: match.checkStatus,
                failureReason: match.hint ?? match.failureReason ?? null,
              }
            : link;
        }),
      }));

      if (hasUnknownLinkId) {
        // Liên kết vừa thêm mới trong phiên (API-29 chỉ trả { version }): đồng bộ lại danh sách `links`
        // từ API-28 để hiển thị ngay trạng thái kiểm tra và hướng dẫn cạnh từng ô URL mà không đổi nội dung đang gõ.
        void openRoundSubmission(teamId, roundId)
          .then((latest) => {
            if (!mountedRef.current) return;
            updateSubmission((current) => ({
              ...current,
              links: latest.links.map((link) => {
                const match = statusMap.get(link.id);
                return match
                  ? {
                      ...link,
                      checkStatus: match.checkStatus,
                      failureReason: match.hint ?? match.failureReason ?? link.failureReason,
                    }
                  : link;
              }),
            }));
          })
          .catch(() => undefined);
      }
    },
    [mountedRef, roundId, submissionRef, teamId, updateSubmission],
  );

  const handleRunPreflight = useCallback(async () => {
    const submission = submissionRef.current;
    if (submission === null || isFileChangePending()) return;

    setPreflightLoading(true);
    setPreflightError(null);

    // Đảm bảo bản nháp mới nhất đã được lưu lên máy chủ trước khi chạy kiểm tra tiền nộp.
    if (revisions.hasUnsaved() && editableRef.current) {
      const savedOk = await performSave("AUTOSAVE");
      if (!savedOk) {
        if (mountedRef.current) {
          setPreflightLoading(false);
          setPreflightError({
            message: "Cần lưu bản nháp hiện tại trước khi kiểm tra.",
            hint: "Khắc phục lỗi lưu bản nháp ở vùng soạn thảo rồi chạy kiểm tra lại.",
          });
        }
        return;
      }
    } else if (saveInFlightRef.current !== null) {
      await saveInFlightRef.current;
    }

    const checkStart = preflightFiles.beginCheck(submissionRef.current?.files ?? []);
    try {
      const result = await runSubmissionPreflight(submission.submissionId);
      if (!mountedRef.current) return;
      setFilesChangedAfterPreflight(
        preflightFiles.completeCheck(checkStart, submissionRef.current?.files ?? []),
      );
      setPreflightResult(result);

      if (result.links && result.links.length > 0) {
        syncSubmissionLinks(result.links);
      }
    } catch (error) {
      if (!mountedRef.current) return;
      if (isSubmissionApiClientError(error)) {
        if (error.errorCode === "UNAUTHENTICATED") setSessionExpired(true);
        setPreflightError({
          message: error.message,
          hint: error.hint,
          correlationId: error.correlationId,
        });
      } else {
        setPreflightError({
          message: "Không kiểm tra được bài nộp lúc này.",
          hint: "Thử lại sau ít giây.",
        });
      }
    } finally {
      if (mountedRef.current) {
        setPreflightLoading(false);
      }
    }
  }, [
    editableRef,
    isFileChangePending,
    mountedRef,
    performSave,
    preflightFiles,
    revisions,
    saveInFlightRef,
    setFilesChangedAfterPreflight,
    setSessionExpired,
    submissionRef,
    syncSubmissionLinks,
  ]);

  const handleSubmitOfficial = useCallback(
    async (confirmedVersion: number): Promise<boolean> => {
      const submission = submissionRef.current;
      if (submission === null || submitInFlightRef.current) return false;

      submitInFlightRef.current = true;
      setSubmitLoading(true);
      clearSubmitFeedback();

      try {
        if (saveInFlightRef.current !== null) {
          await saveInFlightRef.current;
        }
        if (revisions.hasUnsaved() || serverVersionRef.current !== confirmedVersion) {
          if (mountedRef.current) {
            setSubmitError({
              message: `Nội dung hồ sơ đã thay đổi so với phiên bản #${confirmedVersion} mà bạn vừa xác nhận.`,
              hint: "Lưu bản nháp mới nhất và kiểm tra lại trước khi nộp chính thức.",
            });
          }
          return false;
        }
        if (isFileChangePending() || !editableRef.current) {
          if (mountedRef.current) {
            setSubmitError({
              message: "Hồ sơ vừa thay đổi nên chưa gửi bài nộp.",
              hint: "Chờ tệp xử lý xong, xem lại hạn nộp rồi kiểm tra lại.",
            });
          }
          return false;
        }

        const existingAttempt = pendingSubmitIdempotencyRef.current;
        const idempotencyKey =
          existingAttempt !== null && existingAttempt.version === confirmedVersion
            ? existingAttempt.key
            : createIdempotencyKey();
        pendingSubmitIdempotencyRef.current = { key: idempotencyKey, version: confirmedVersion };

        const response = await submitSubmissionOfficial(submission.submissionId, {
          idempotencyKey,
          submissionVersion: confirmedVersion,
        });
        if (!mountedRef.current) return true;

        pendingSubmitIdempotencyRef.current = null;
        let promotedFromVersionZero = false;
        updateSubmission((current) => {
          promotedFromVersionZero = current.currentVersion === 0;
          const nextCurrentVersion = promotedFromVersionZero
            ? response.submittedVersion
            : current.currentVersion;
          serverVersionRef.current = nextCurrentVersion;
          return {
            ...current,
            status: response.status,
            currentVersion: nextCurrentVersion,
            submittedVersion: response.submittedVersion,
            submittedAt: response.submittedAt,
          };
        });
        if (promotedFromVersionZero) {
          setPreflightResult((prev) =>
            prev === null ? null : { ...prev, checkedVersion: response.submittedVersion },
          );
        }
        setSubmitSuccessMessage(
          `Đã nộp bài chính thức thành công (Phiên bản #${response.submittedVersion} lúc ${formatVietnamDateTime(response.submittedAt)}).`,
        );
        void loadVersions(submission.submissionId, 1);
        return true;
      } catch (error) {
        if (!mountedRef.current) return false;
        if (isSubmissionApiClientError(error)) {
          const isAmbiguousTransportError =
            error.isNetworkError || error.statusCode >= 500 || error.statusCode === 0;
          if (!isAmbiguousTransportError) {
            pendingSubmitIdempotencyRef.current = null;
          }
          if (error.errorCode === "UNAUTHENTICATED") setSessionExpired(true);
          if (error.errorCode === "DEADLINE_PASSED") setServerReportedDeadlinePassed(true);
          if (
            error.errorCode === "PREFLIGHT_FAILED" ||
            error.errorCode === "INTER_SCHOOL_REQUIRED"
          ) {
            const failedChecks = extractPreflightFailureChecks(error);
            if (failedChecks !== null) {
              const files = submissionRef.current?.files ?? [];
              setFilesChangedAfterPreflight(
                preflightFiles.completeCheck(preflightFiles.beginCheck(files), files),
              );
              setPreflightResult({
                passed: false,
                checkedVersion: confirmedVersion,
                checks: failedChecks,
              });
            }
            const failedLinks = extractPreflightFailureLinks(error);
            if (failedLinks !== null) {
              syncSubmissionLinks(failedLinks);
            }
          }
          setSubmitError({
            message: error.message,
            hint: error.hint,
            correlationId: error.correlationId,
          });
        } else {
          setSubmitError({
            message: "Không thể nộp bài chính thức lúc này.",
            hint: "Thử lại sau ít giây.",
          });
        }
        return false;
      } finally {
        submitInFlightRef.current = false;
        if (mountedRef.current) {
          setSubmitLoading(false);
        }
      }
    },
    [
      clearSubmitFeedback,
      editableRef,
      isFileChangePending,
      loadVersions,
      mountedRef,
      pendingSubmitIdempotencyRef,
      preflightFiles,
      revisions,
      saveInFlightRef,
      serverVersionRef,
      setFilesChangedAfterPreflight,
      setServerReportedDeadlinePassed,
      setSessionExpired,
      setSubmitError,
      setSubmitSuccessMessage,
      submissionRef,
      syncSubmissionLinks,
      updateSubmission,
    ],
  );

  return {
    preflightResult,
    preflightLoading,
    preflightError,
    submitLoading,
    resetPreflightFeedback,
    handleRunPreflight,
    handleSubmitOfficial,
  };
}

export type PreflightSubmit = ReturnType<typeof usePreflightSubmit>;
