// Mở hồ sơ dự thi (API-22, API-28, API-167) và tải lại bản mới nhất từ máy chủ.
import { useCallback, useEffect, useRef, useState } from "react";

import {
  fetchTeamSpaceContext,
  initRoundSubmission,
  isSubmissionApiClientError,
  openRoundSubmission,
  type SubmissionDetailResponse,
  type TeamSpaceContextResponse,
} from "@/lib/submissions/api-client";
import {
  clearLocalDraftSnapshot,
  readLocalDraftSnapshot,
  writeLocalDraftSnapshot,
} from "@/lib/submissions/local-draft-storage";
import {
  areDraftContentsEqual,
  buildDraftContentFromServer,
  buildFilesSignature,
} from "@/lib/submissions/workspace-model";
import type { LoadVersions } from "./use-submission-versions";

import type { WorkspaceSession } from "./use-workspace-session";

interface WorkspaceTarget {
  readonly teamId: string;
  readonly roundId: string;
  readonly currentUserId: string;
}

export function useWorkspaceLoader(
  session: WorkspaceSession,
  { teamId, roundId, currentUserId }: WorkspaceTarget,
  loadVersions: LoadVersions,
) {
  const {
    submissionRef,
    contentRef,
    serverVersionRef,
    editRevisionRef,
    savedRevisionRef,
    preservedRevisionRef,
    preflightFilesSignatureRef,
    saveUiPhaseRef,
    localRecoveryOfferRef,
    mountedRef,
    setLoadState,
    setContent,
    setServerContent,
    setSaveUiState,
    setLocalRecoveryOffer,
    setLockNotice,
    setSessionExpired,
    setFilesChangedAfterPreflight,
  } = session;

  const reloadTriggerRef = useRef(0);
  const [reloadNonce, setReloadNonce] = useState(0);

  const hydrateWorkspace = useCallback(
    (team: TeamSpaceContextResponse, submission: SubmissionDetailResponse) => {
      const serverDraft = buildDraftContentFromServer(submission.fields, submission.links);
      submissionRef.current = submission;
      serverVersionRef.current = submission.currentVersion;
      contentRef.current = serverDraft;
      editRevisionRef.current = 0;
      savedRevisionRef.current = 0;
      preservedRevisionRef.current = 0;

      setServerContent(serverDraft);
      setContent(serverDraft);
      saveUiPhaseRef.current = "idle";
      setSaveUiState({ phase: "idle" });
      setLockNotice(null);
      setSessionExpired(false);
      setLoadState({ status: "ready", team, submission });
      if (preflightFilesSignatureRef.current !== null) {
        const nextFilesSig = buildFilesSignature(submission.files);
        setFilesChangedAfterPreflight(nextFilesSig !== preflightFilesSignatureRef.current);
      }

      const storedLocal = readLocalDraftSnapshot(currentUserId, submission.submissionId);
      if (
        storedLocal !== null &&
        !areDraftContentsEqual(
          { fields: storedLocal.fields, linkValues: storedLocal.linkValues },
          serverDraft,
        )
      ) {
        localRecoveryOfferRef.current = storedLocal;
        setLocalRecoveryOffer(storedLocal);
      } else {
        localRecoveryOfferRef.current = null;
        setLocalRecoveryOffer(null);
      }

      void loadVersions(submission.submissionId, 1);
    },
    [
      contentRef,
      currentUserId,
      editRevisionRef,
      loadVersions,
      localRecoveryOfferRef,
      preflightFilesSignatureRef,
      preservedRevisionRef,
      saveUiPhaseRef,
      savedRevisionRef,
      serverVersionRef,
      setContent,
      setFilesChangedAfterPreflight,
      setLoadState,
      setLocalRecoveryOffer,
      setLockNotice,
      setSaveUiState,
      setServerContent,
      setSessionExpired,
      submissionRef,
    ],
  );

  // Tải dữ liệu ban đầu qua API-22 + API-28 (và API-167 idempotent nếu vòng chưa khởi tạo nháp).
  useEffect(() => {
    const controller = new AbortController();
    const requestToken = reloadTriggerRef.current + 1;
    reloadTriggerRef.current = requestToken;

    async function bootstrap() {
      let team: TeamSpaceContextResponse;
      try {
        team = await fetchTeamSpaceContext(teamId, controller.signal);
      } catch (error) {
        if (controller.signal.aborted || !mountedRef.current) return;
        if (isSubmissionApiClientError(error)) {
          if (error.statusCode === 404) {
            setLoadState({ status: "not_found" });
            return;
          }
          setLoadState({
            status: "error",
            message: error.message,
            hint: error.hint,
            correlationId: error.correlationId,
            isUnauthenticated: error.errorCode === "UNAUTHENTICATED",
          });
          return;
        }
        setLoadState({
          status: "error",
          message: "Không thể tải thông tin đội thi.",
          hint: "Kiểm tra kết nối mạng rồi thử lại.",
        });
        return;
      }

      try {
        const submission = await openRoundSubmission(teamId, roundId, controller.signal);
        if (controller.signal.aborted || !mountedRef.current) return;
        hydrateWorkspace(team, submission);
        return;
      } catch (openError) {
        if (controller.signal.aborted || !mountedRef.current) return;
        if (!isSubmissionApiClientError(openError) || openError.statusCode !== 404) {
          const err = isSubmissionApiClientError(openError)
            ? openError
            : {
                message: "Không thể mở hồ sơ dự thi.",
                hint: "Thử tải lại trang sau ít giây.",
                correlationId: undefined,
                errorCode: "INTERNAL_ERROR",
              };
          setLoadState({
            status: "error",
            message: err.message,
            hint: err.hint,
            correlationId: err.correlationId,
            isUnauthenticated: err.errorCode === "UNAUTHENTICATED",
          });
          return;
        }
      }

      // API-28 trả 404 trong khi đội hợp lệ: thử khởi tạo bản nháp idempotent qua API-167.
      try {
        const initialized = await initRoundSubmission(teamId, roundId);
        if (controller.signal.aborted || !mountedRef.current) return;
        hydrateWorkspace(team, initialized);
      } catch (initError) {
        if (controller.signal.aborted || !mountedRef.current) return;
        if (isSubmissionApiClientError(initError)) {
          if (initError.statusCode === 404) {
            setLoadState({ status: "not_found" });
            return;
          }
          if (initError.statusCode === 409) {
            setLoadState({
              status: "unavailable",
              team,
              message: initError.message,
              hint: initError.hint,
            });
            return;
          }
          setLoadState({
            status: "error",
            message: initError.message,
            hint: initError.hint,
            correlationId: initError.correlationId,
            isUnauthenticated: initError.errorCode === "UNAUTHENTICATED",
          });
          return;
        }
        setLoadState({
          status: "error",
          message: "Không thể khởi tạo hồ sơ dự thi của vòng.",
          hint: "Thử tải lại trang sau ít giây.",
        });
      }
    }

    void bootstrap();

    return () => {
      controller.abort();
    };
  }, [hydrateWorkspace, mountedRef, reloadNonce, roundId, setLoadState, teamId]);

  const retryLoad = useCallback(() => {
    setLoadState({ status: "loading" });
    setReloadNonce((n) => n + 1);
  }, [setLoadState]);

  return { hydrateWorkspace, retryLoad };
}

type HydrateWorkspace = ReturnType<typeof useWorkspaceLoader>["hydrateWorkspace"];

export function useReloadLatest(
  session: WorkspaceSession,
  { teamId, roundId, currentUserId }: WorkspaceTarget,
  hydrateWorkspace: HydrateWorkspace,
  resetFileFeedback: () => void,
) {
  const {
    contentRef,
    serverVersionRef,
    editRevisionRef,
    preservedRevisionRef,
    localRecoveryOfferRef,
    mountedRef,
    setSaveUiState,
    setSessionExpired,
    setRestoreFeedback,
    setPreflightError,
    setSubmitError,
    clearAutosaveTimer,
    clearRateLimitTimer,
  } = session;

  const [reloadingLatest, setReloadingLatest] = useState(false);

  const handleReloadLatest = useCallback(async () => {
    setReloadingLatest(true);
    clearAutosaveTimer();
    clearRateLimitTimer();
    try {
      const [team, submission] = await Promise.all([
        fetchTeamSpaceContext(teamId),
        openRoundSubmission(teamId, roundId),
      ]);
      if (!mountedRef.current) return;
      if (editRevisionRef.current > preservedRevisionRef.current) {
        writeLocalDraftSnapshot({
          submissionId: submission.submissionId,
          userId: currentUserId,
          baseVersion: serverVersionRef.current,
          fields: contentRef.current.fields,
          linkValues: contentRef.current.linkValues,
          updatedAtMs: Date.now(),
        });
      } else if (localRecoveryOfferRef.current === null) {
        clearLocalDraftSnapshot(currentUserId, submission.submissionId);
      }
      setRestoreFeedback(null);
      setPreflightError(null);
      setSubmitError(null);
      resetFileFeedback();
      hydrateWorkspace(team, submission);
    } catch (error) {
      if (!mountedRef.current) return;
      if (isSubmissionApiClientError(error)) {
        if (error.errorCode === "UNAUTHENTICATED") setSessionExpired(true);
        setSaveUiState({
          phase: "error",
          message: error.message,
          hint: error.hint,
        });
      }
    } finally {
      if (mountedRef.current) {
        setReloadingLatest(false);
      }
    }
  }, [
    clearAutosaveTimer,
    clearRateLimitTimer,
    contentRef,
    currentUserId,
    editRevisionRef,
    hydrateWorkspace,
    localRecoveryOfferRef,
    mountedRef,
    preservedRevisionRef,
    resetFileFeedback,
    roundId,
    serverVersionRef,
    setPreflightError,
    setRestoreFeedback,
    setSaveUiState,
    setSessionExpired,
    setSubmitError,
    teamId,
  ]);

  return { reloadingLatest, handleReloadLatest };
}
