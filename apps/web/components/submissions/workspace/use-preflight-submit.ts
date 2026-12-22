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
  type SubmissionDetailResponse,
  type SubmissionPreflightResponse,
} from "@/lib/submissions/api-client";
import { buildFilesSignature, formatVietnamDateTime } from "@/lib/submissions/workspace-model";
import type { PerformSave } from "./use-draft-save";
import type { LoadVersions } from "./use-submission-versions";

import type { WorkspaceSession } from "./use-workspace-session";

interface PreflightSubmitOptions {
  readonly teamId: string;
  readonly roundId: string;
  readonly performSave: PerformSave;
  readonly loadVersions: LoadVersions;
}

export function usePreflightSubmit(
  session: WorkspaceSession,
  { teamId, roundId, performSave, loadVersions }: PreflightSubmitOptions,
) {
  const {
    submissionRef,
    serverVersionRef,
    editRevisionRef,
    savedRevisionRef,
    saveInFlightRef,
    preflightFilesSignatureRef,
    filesMutationSeqRef,
    pendingSubmitIdempotencyRef,
    editableRef,
    mountedRef,
    setLoadState,
    setSessionExpired,
    setServerReportedDeadlinePassed,
    setPreflightError,
    setSubmitError,
    setSubmitSuccessMessage,
    setFilesChangedAfterPreflight,
  } = session;

  const [preflightResult, setPreflightResult] = useState<SubmissionPreflightResponse | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [submitLoading, setSubmitLoading] = useState(false);
  const submitInFlightRef = useRef(false);

  const syncSubmissionLinks = useCallback(
    (updates: readonly PreflightLinkStatusItem[]) => {
      if (updates.length === 0) return;
      const statusMap = new Map(updates.map((item) => [item.id, item]));
      const currentLinks = submissionRef.current?.links ?? [];
      const knownIds = new Set(currentLinks.map((link) => link.id));
      const hasUnknownLinkId = updates.some((item) => !knownIds.has(item.id));

      setLoadState((prev) => {
        if (prev.status !== "ready") return prev;
        const updatedLinks = prev.submission.links.map((link) => {
          const match = statusMap.get(link.id);
          return match
            ? {
                ...link,
                checkStatus: match.checkStatus,
                failureReason: match.hint ?? match.failureReason ?? null,
              }
            : link;
        });
        const updated = { ...prev.submission, links: updatedLinks };
        submissionRef.current = updated;
        return { ...prev, submission: updated };
      });

      if (hasUnknownLinkId) {
        // Liên kết vừa thêm mới trong phiên (API-29 chỉ trả { version }): đồng bộ lại danh sách `links`
        // từ API-28 để hiển thị ngay trạng thái kiểm tra và hướng dẫn cạnh từng ô URL mà không đổi nội dung đang gõ.
        void openRoundSubmission(teamId, roundId)
          .then((latest) => {
            if (!mountedRef.current) return;
            setLoadState((prev) => {
              if (prev.status !== "ready") return prev;
              const mergedLinks = latest.links.map((link) => {
                const match = statusMap.get(link.id);
                return match
                  ? {
                      ...link,
                      checkStatus: match.checkStatus,
                      failureReason: match.hint ?? match.failureReason ?? link.failureReason,
                    }
                  : link;
              });
              const updated = { ...prev.submission, links: mergedLinks };
              submissionRef.current = updated;
              return { ...prev, submission: updated };
            });
          })
          .catch(() => undefined);
      }
    },
    [mountedRef, roundId, setLoadState, submissionRef, teamId],
  );

  const handleRunPreflight = useCallback(async () => {
    const submission = submissionRef.current;
    if (submission === null) return;

    setPreflightLoading(true);
    setPreflightError(null);

    // Đảm bảo bản nháp mới nhất đã được lưu lên máy chủ trước khi chạy kiểm tra tiền nộp.
    if (editRevisionRef.current > savedRevisionRef.current && editableRef.current) {
      const savedOk = await performSave("AUTOSAVE");
      if (!savedOk) {
        if (mountedRef.current) {
          setPreflightLoading(false);
          setPreflightError({
            message: "Cần lưu bản nháp hiện tại trước khi chạy kiểm tra tiền nộp.",
            hint: "Khắc phục lỗi lưu bản nháp ở vùng soạn thảo rồi chạy kiểm tra lại.",
          });
        }
        return;
      }
    } else if (saveInFlightRef.current !== null) {
      await saveInFlightRef.current;
    }

    const filesSigBefore = buildFilesSignature(submissionRef.current?.files ?? []);
    const filesSeqBefore = filesMutationSeqRef.current;
    try {
      const result = await runSubmissionPreflight(submission.submissionId);
      if (!mountedRef.current) return;
      preflightFilesSignatureRef.current = filesSigBefore;
      setFilesChangedAfterPreflight(
        filesMutationSeqRef.current !== filesSeqBefore ||
          buildFilesSignature(submissionRef.current?.files ?? []) !== filesSigBefore,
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
          message: "Không thể chạy danh sách kiểm tra tiền nộp.",
          hint: "Thử lại sau ít giây.",
        });
      }
    } finally {
      if (mountedRef.current) {
        setPreflightLoading(false);
      }
    }
  }, [
    editRevisionRef,
    editableRef,
    filesMutationSeqRef,
    mountedRef,
    performSave,
    preflightFilesSignatureRef,
    saveInFlightRef,
    savedRevisionRef,
    setFilesChangedAfterPreflight,
    setPreflightError,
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
      setSubmitError(null);
      setSubmitSuccessMessage(null);

      try {
        if (saveInFlightRef.current !== null) {
          await saveInFlightRef.current;
        }
        if (
          editRevisionRef.current > savedRevisionRef.current ||
          serverVersionRef.current !== confirmedVersion
        ) {
          if (mountedRef.current) {
            setSubmitError({
              message: `Nội dung hồ sơ đã thay đổi so với phiên bản #${confirmedVersion} mà bạn vừa xác nhận.`,
              hint: "Lưu bản nháp mới nhất và chạy lại kiểm tra tiền nộp trước khi gửi nộp chính thức.",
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
        setLoadState((prev) => {
          if (prev.status !== "ready") return prev;
          promotedFromVersionZero = prev.submission.currentVersion === 0;
          const nextCurrentVersion = promotedFromVersionZero
            ? response.submittedVersion
            : prev.submission.currentVersion;
          serverVersionRef.current = nextCurrentVersion;
          const updated: SubmissionDetailResponse = {
            ...prev.submission,
            status: response.status,
            currentVersion: nextCurrentVersion,
            submittedVersion: response.submittedVersion,
            submittedAt: response.submittedAt,
          };
          submissionRef.current = updated;
          return { ...prev, submission: updated };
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
              preflightFilesSignatureRef.current = buildFilesSignature(
                submissionRef.current?.files ?? [],
              );
              setFilesChangedAfterPreflight(false);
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
      editRevisionRef,
      loadVersions,
      mountedRef,
      pendingSubmitIdempotencyRef,
      preflightFilesSignatureRef,
      saveInFlightRef,
      savedRevisionRef,
      serverVersionRef,
      setFilesChangedAfterPreflight,
      setLoadState,
      setServerReportedDeadlinePassed,
      setSessionExpired,
      setSubmitError,
      setSubmitSuccessMessage,
      submissionRef,
      syncSubmissionLinks,
    ],
  );

  return {
    preflightResult,
    preflightLoading,
    submitLoading,
    handleRunPreflight,
    handleSubmitOfficial,
  };
}

export type PreflightSubmit = ReturnType<typeof usePreflightSubmit>;
