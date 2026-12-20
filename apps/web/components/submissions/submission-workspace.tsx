"use client";
// Không gian soạn và nộp bài desktop-first SC-10 (/teams/[teamId]/submissions/[roundId], T-074, T-089).
// Tích hợp đầy đủ API-22, API-28, API-167, API-29..API-35, API-37 và API-38.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { CountdownTimer, ErrorAlert, Icon, LoadingSkeleton, NotFoundState } from "@/components/ui";
import {
  acquireSubmissionFieldLock,
  createIdempotencyKey,
  deleteSubmissionFile,
  downloadSubmissionFile,
  extractFieldLockErrorDetails,
  extractPreflightFailureChecks,
  extractPreflightFailureLinks,
  extractRetryAfterSeconds,
  extractVersionConflictDetails,
  fetchSubmissionVersions,
  fetchTeamSpaceContext,
  initRoundSubmission,
  isSubmissionApiClientError,
  openRoundSubmission,
  releaseSubmissionFieldLock,
  restoreSubmissionVersion,
  runSubmissionPreflight,
  saveSubmissionDraft,
  submitSubmissionOfficial,
  uploadSubmissionFile,
  type ActiveFieldLockItem,
  type PreflightLinkStatusItem,
  type SubmissionDetailResponse,
  type SubmissionFileItem,
  type SubmissionPreflightResponse,
  type SubmissionVersionItem,
  type TeamSpaceContextResponse,
} from "@/lib/submissions/api-client";
import {
  clearLocalDraftSnapshot,
  computeCrossTabAutosaveWaitMs,
  markCrossTabAutosaveSent,
  readLocalDraftSnapshot,
  writeLocalDraftSnapshot,
  type LocalDraftSnapshot,
} from "@/lib/submissions/local-draft-storage";
import {
  AUTOSAVE_DEBOUNCE_MS,
  areDraftContentsEqual,
  buildDraftContentFromServer,
  buildFilesSignature,
  formatVietnamDateTime,
  getFieldDisplayLabel,
  pruneExpiredLocks,
  resolveWorkspaceEditability,
  serializeDraftForApi,
  validateLinkValues,
  type DraftEditorContent,
  type SaveUiState,
} from "@/lib/submissions/workspace-model";
import { SUBMISSION_FIELD_LOCK_HEARTBEAT_SECONDS } from "@ud-nexus/core";

import { LocalRecoveryBanner, VersionConflictBanner } from "./conflict-recovery-banner";
import { PreflightSubmitPanel } from "./preflight-submit-panel";
import { SubmissionEditorFields } from "./submission-editor-fields";
import type { FileUiError } from "./submission-files-section";
import { SubmissionWorkspaceHeader } from "./submission-workspace-header";
import { VersionHistoryPanel } from "./version-history-panel";

export interface SubmissionWorkspaceProps {
  readonly teamId: string;
  readonly roundId: string;
  readonly currentUserId: string;
  readonly serverNowIso: string;
  /** Tùy chọn ghi đè thời gian debounce (chỉ dùng trong kiểm thử tự động). */
  readonly autosaveDebounceMs?: number;
}

type LoadState =
  | { readonly status: "loading" }
  | { readonly status: "not_found" }
  | {
      readonly status: "unavailable";
      readonly team: TeamSpaceContextResponse;
      readonly message: string;
      readonly hint: string;
    }
  | {
      readonly status: "error";
      readonly message: string;
      readonly hint: string;
      readonly correlationId?: string;
      readonly isUnauthenticated?: boolean;
    }
  | {
      readonly status: "ready";
      readonly team: TeamSpaceContextResponse;
      readonly submission: SubmissionDetailResponse;
    };

type UtilityTab = "preflight" | "versions";

const VERSIONS_PAGE_SIZE = 15;

export function SubmissionWorkspace({
  teamId,
  roundId,
  currentUserId,
  serverNowIso,
  autosaveDebounceMs = AUTOSAVE_DEBOUNCE_MS,
}: SubmissionWorkspaceProps) {
  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });
  const [content, setContent] = useState<DraftEditorContent>({ fields: {}, linkValues: {} });
  const [serverContent, setServerContent] = useState<DraftEditorContent>({
    fields: {},
    linkValues: {},
  });
  const [saveUiState, setSaveUiState] = useState<SaveUiState>({ phase: "idle" });
  const [localRecoveryOffer, setLocalRecoveryOffer] = useState<LocalDraftSnapshot | null>(null);
  const [activeOwnLockField, setActiveOwnLockField] = useState<string | null>(null);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [serverReportedDeadlinePassed, setServerReportedDeadlinePassed] = useState(false);
  const [reloadingLatest, setReloadingLatest] = useState(false);
  const [activeTab, setActiveTab] = useState<UtilityTab>("preflight");

  // Lịch sử phiên bản (API-32 & API-33)
  const [versions, setVersions] = useState<readonly SubmissionVersionItem[]>([]);
  const [versionsPage, setVersionsPage] = useState(1);
  const [versionsTotalPages, setVersionsTotalPages] = useState(1);
  const [versionsTotal, setVersionsTotal] = useState(0);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState<{
    readonly message: string;
    readonly hint: string;
    readonly correlationId?: string;
  } | null>(null);
  const [restoringVersion, setRestoringVersion] = useState<number | null>(null);
  const [restoreFeedback, setRestoreFeedback] = useState<{
    readonly tone: "info" | "warning" | "danger" | "success";
    readonly message: string;
    readonly hint?: string;
  } | null>(null);

  // Kiểm tra tiền nộp & Nộp bài chính thức (API-34 & API-35)
  const [preflightResult, setPreflightResult] = useState<SubmissionPreflightResponse | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightError, setPreflightError] = useState<{
    readonly message: string;
    readonly hint: string;
    readonly correlationId?: string;
  } | null>(null);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [submitError, setSubmitError] = useState<{
    readonly message: string;
    readonly hint: string;
    readonly correlationId?: string;
  } | null>(null);
  const [submitSuccessMessage, setSubmitSuccessMessage] = useState<string | null>(null);
  const [filesChangedAfterPreflight, setFilesChangedAfterPreflight] = useState(false);

  // Quản lý tệp dự thi (API-37 & API-38, T-089)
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

  // Refs chống stale closure, race condition & double submit
  const submissionRef = useRef<SubmissionDetailResponse | null>(null);
  const contentRef = useRef<DraftEditorContent>(content);
  const serverVersionRef = useRef(0);
  const editRevisionRef = useRef(0);
  const savedRevisionRef = useRef(0);
  /** Revision cao nhất đã được máy chủ bảo toàn (API-29 200 hoặc 409 VERSION_CONFLICT kèm recoveryVersion). */
  const preservedRevisionRef = useRef(0);
  const editorTabIdRef = useRef<string | null>(null);
  const saveSeqRef = useRef(0);
  const latestAppliedSaveSeqRef = useRef(0);
  const saveInFlightRef = useRef<Promise<boolean> | null>(null);
  const submitInFlightRef = useRef(false);
  const restoringInFlightRef = useRef(false);
  const uploadInFlightRef = useRef(false);
  const deleteInFlightRef = useRef(false);
  const downloadingIdsRef = useRef<Set<string>>(new Set());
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
  const focusedFieldRef = useRef<string | null>(null);
  const saveUiPhaseRef = useRef<SaveUiState["phase"]>("idle");
  const localRecoveryOfferRef = useRef<LocalDraftSnapshot | null>(null);
  const editableRef = useRef(true);
  const mountedRef = useRef(true);
  const reloadTriggerRef = useRef(0);
  const [reloadNonce, setReloadNonce] = useState(0);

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

  const getEditorTabId = useCallback((): string => {
    editorTabIdRef.current ??= createIdempotencyKey();
    return editorTabIdRef.current;
  }, []);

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

  const loadVersions = useCallback(async (submissionId: string, page: number) => {
    setVersionsLoading(true);
    setVersionsError(null);
    try {
      const response = await fetchSubmissionVersions(submissionId, page, VERSIONS_PAGE_SIZE);
      if (!mountedRef.current) return;
      setVersions(response.data);
      setVersionsPage(response.meta.page);
      setVersionsTotalPages(Math.max(1, response.meta.totalPages));
      setVersionsTotal(response.meta.total);
    } catch (error) {
      if (!mountedRef.current) return;
      if (isSubmissionApiClientError(error)) {
        if (error.errorCode === "UNAUTHENTICATED") {
          setSessionExpired(true);
        }
        setVersionsError({
          message: error.message,
          hint: error.hint,
          correlationId: error.correlationId,
        });
      } else {
        setVersionsError({
          message: "Không tải được danh sách phiên bản.",
          hint: "Thử làm mới sau ít giây.",
        });
      }
    } finally {
      if (mountedRef.current) {
        setVersionsLoading(false);
      }
    }
  }, []);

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
    [currentUserId, loadVersions],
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
  }, [teamId, roundId, reloadNonce, hydrateWorkspace]);

  // Tính quyền chỉnh sửa theo dữ liệu máy chủ
  const editability =
    loadState.status === "ready"
      ? resolveWorkspaceEditability({
          submissionStatus: loadState.submission.status,
          teamStatus: loadState.team.status,
          roundStatus:
            loadState.team.currentRound?.id === roundId
              ? loadState.team.currentRound.status
              : undefined,
          serverReportedDeadlinePassed,
        })
      : { editable: false, reason: null };

  useEffect(() => {
    editableRef.current = editability.editable;
  }, [editability.editable]);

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
    [clearAutosaveTimer, clearRateLimitTimer, currentUserId, loadVersions, upsertFieldLock],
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
    [autosaveDebounceMs, clearAutosaveTimer, currentUserId, performSave],
  );

  useEffect(() => {
    scheduleAutosaveRef.current = scheduleAutosave;
  }, [scheduleAutosave]);

  const releaseOwnLock = useCallback(
    async (fieldKey: string, keepalive = false) => {
      const submission = submissionRef.current;
      clearLockHeartbeat();
      if (activeOwnLockFieldRef.current === fieldKey) {
        activeOwnLockFieldRef.current = null;
        if (!keepalive && mountedRef.current) {
          setActiveOwnLockField(null);
        }
      }
      if (submission === null) return;
      if (!keepalive && mountedRef.current) {
        removeFieldLock(fieldKey);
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
    [clearLockHeartbeat, getEditorTabId, removeFieldLock],
  );

  // Lắng nghe trạng thái mạng, dọn khóa hết hạn, bảo vệ beforeunload và nhả khóa khi rời trang.
  useEffect(() => {
    function handleOffline() {
      clearAutosaveTimer();
      setSaveUiState({ phase: "offline" });
    }

    function handleOnline() {
      if (
        editRevisionRef.current > savedRevisionRef.current &&
        saveUiPhaseRef.current !== "conflict"
      ) {
        void performSave("AUTOSAVE");
      } else if (saveUiPhaseRef.current === "offline") {
        setSaveUiState({ phase: "idle" });
      }
    }

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (editRevisionRef.current > savedRevisionRef.current || saveInFlightRef.current !== null) {
        event.preventDefault();
        event.returnValue = "";
      }
    }

    function handlePageHide() {
      const heldField = activeOwnLockFieldRef.current;
      if (heldField !== null) {
        void releaseOwnLock(heldField, true);
      }
    }

    const expirySweep = setInterval(() => {
      const referenceNowMs = Date.now() + serverClockOffsetMsRef.current;
      setLoadState((prev) => {
        if (prev.status !== "ready" || prev.submission.fieldLocks.length === 0) return prev;
        const nextLocks = pruneExpiredLocks(prev.submission.fieldLocks, referenceNowMs);
        if (nextLocks.length === prev.submission.fieldLocks.length) return prev;
        const updated: SubmissionDetailResponse = {
          ...prev.submission,
          fieldLocks: nextLocks,
        };
        submissionRef.current = updated;
        return { ...prev, submission: updated };
      });
    }, 5000);

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      clearInterval(expirySweep);
      clearAutosaveTimer();
      clearRateLimitTimer();
      clearLockHeartbeat();
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handlePageHide);
      const heldField = activeOwnLockFieldRef.current;
      if (heldField !== null) {
        void releaseOwnLock(heldField, true);
      }
    };
  }, [clearAutosaveTimer, clearLockHeartbeat, clearRateLimitTimer, performSave, releaseOwnLock]);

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
    [roundId, teamId],
  );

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
    [currentUserId, scheduleAutosave],
  );

  const handleFieldChange = useCallback(
    (fieldKey: string, value: string) => {
      const prev = contentRef.current;
      applyLocalEdit({
        fields: { ...prev.fields, [fieldKey]: value },
        linkValues: prev.linkValues,
      });
    },
    [applyLocalEdit],
  );

  const handleLinkChange = useCallback(
    (fieldKey: string, value: string) => {
      const prev = contentRef.current;
      applyLocalEdit({
        fields: prev.fields,
        linkValues: { ...prev.linkValues, [fieldKey]: value },
      });
    },
    [applyLocalEdit],
  );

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

          clearLockHeartbeat();
          lockHeartbeatTimerRef.current = setInterval(() => {
            if (!mountedRef.current || activeOwnLockFieldRef.current !== fieldKey) {
              clearLockHeartbeat();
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
                  clearLockHeartbeat();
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
    [clearLockHeartbeat, currentUserId, getEditorTabId, releaseOwnLock, upsertFieldLock],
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
      setFileUploadError(null);
      setFileUploadSuccessMessage(null);
      setFileRefreshError(null);
      setFileActionErrors({});
      setFileActionSuccessMessage(null);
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
  }, [clearAutosaveTimer, clearRateLimitTimer, currentUserId, hydrateWorkspace, roundId, teamId]);

  const handleRestoreLocalOffer = useCallback(() => {
    if (localRecoveryOffer === null) return;
    localRecoveryOfferRef.current = null;
    applyLocalEdit({
      fields: { ...contentRef.current.fields, ...localRecoveryOffer.fields },
      linkValues: { ...contentRef.current.linkValues, ...localRecoveryOffer.linkValues },
    });
    setLocalRecoveryOffer(null);
  }, [applyLocalEdit, localRecoveryOffer]);

  const handleDiscardLocalOffer = useCallback(() => {
    const submission = submissionRef.current;
    if (submission !== null) {
      clearLocalDraftSnapshot(currentUserId, submission.submissionId);
    }
    localRecoveryOfferRef.current = null;
    setLocalRecoveryOffer(null);
  }, [currentUserId]);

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
      currentUserId,
      loadVersions,
      performSave,
      upsertFieldLock,
    ],
  );

  const refreshSubmissionFilesOnly = useCallback(
    async (options?: { readonly silent?: boolean }): Promise<boolean> => {
      if (!options?.silent) {
        setFilesRefreshing(true);
        setFileRefreshError(null);
      }
      const seqAtStart = filesMutationSeqRef.current;
      try {
        const latest = await openRoundSubmission(teamId, roundId);
        if (!mountedRef.current) return false;
        // Bỏ qua phản hồi API-28 cũ nếu có upload/delete vừa hoàn tất trong lúc đang tải lại.
        if (filesMutationSeqRef.current !== seqAtStart) return false;
        const nextFilesSig = buildFilesSignature(latest.files);
        setLoadState((prev) => {
          if (prev.status !== "ready") return prev;
          const updated: SubmissionDetailResponse = {
            ...prev.submission,
            files: latest.files,
          };
          submissionRef.current = updated;
          return { ...prev, submission: updated };
        });
        setFileRefreshError(null);
        if (
          preflightFilesSignatureRef.current !== null &&
          nextFilesSig !== preflightFilesSignatureRef.current
        ) {
          setFilesChangedAfterPreflight(true);
          setSubmitSuccessMessage(null);
          setSubmitError(null);
        }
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
    [roundId, teamId],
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
      setFileUploading(true);
      setUploadingFileName(file.name);
      setFileUploadError(null);
      setFileUploadSuccessMessage(null);
      setFileActionSuccessMessage(null);

      try {
        await uploadSubmissionFile(submission.submissionId, file);
        if (!mountedRef.current) return;

        filesMutationSeqRef.current += 1;
        if (preflightFilesSignatureRef.current !== null) {
          setFilesChangedAfterPreflight(true);
          setSubmitSuccessMessage(null);
          setSubmitError(null);
        }

        const refreshed = await refreshSubmissionFilesOnly({ silent: true });
        if (!mountedRef.current) return;

        if (!refreshed) {
          setFileRefreshError({
            message: `Tệp "${file.name}" đã được tải lên nhưng chưa làm mới được danh sách.`,
            hint: "Bấm Thử lại để đồng bộ danh sách tệp mới nhất từ máy chủ.",
          });
        }
        setFileUploadSuccessMessage(
          refreshed
            ? `Đã tải tệp "${file.name}" lên máy chủ. Tệp đang chờ kiểm tra an toàn trước khi cho phép tải xuống hoặc nộp bài.`
            : `Đã tải tệp "${file.name}" lên máy chủ, nhưng chưa làm mới được danh sách. Bấm Thử lại hoặc "Cập nhật trạng thái tệp" để xem tệp mới.`,
        );
      } catch (error) {
        if (!mountedRef.current) return;
        if (isSubmissionApiClientError(error)) {
          if (error.errorCode === "UNAUTHENTICATED") setSessionExpired(true);
          if (error.errorCode === "DEADLINE_PASSED") setServerReportedDeadlinePassed(true);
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
    [refreshSubmissionFilesOnly],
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
    [refreshSubmissionFilesOnly],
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

        filesMutationSeqRef.current += 1;
        // Xóa ngay khỏi state cục bộ sau khi máy chủ xác nhận 204 để số lượng tệp (X/5) và checklist
        // không bị lệch nếu lần đọc lại API-28 ngay sau đó gặp lỗi tạm thời.
        setLoadState((prev) => {
          if (prev.status !== "ready") return prev;
          const updated: SubmissionDetailResponse = {
            ...prev.submission,
            files: prev.submission.files.filter((item) => item.id !== file.id),
          };
          submissionRef.current = updated;
          return { ...prev, submission: updated };
        });
        if (preflightFilesSignatureRef.current !== null) {
          setFilesChangedAfterPreflight(true);
          setSubmitSuccessMessage(null);
          setSubmitError(null);
        }

        const refreshed = await refreshSubmissionFilesOnly({ silent: true });
        if (!mountedRef.current) return true;

        if (!refreshed) {
          setFileRefreshError({
            message: `Tệp "${file.originalName}" đã được xóa trên máy chủ nhưng chưa đồng bộ lại được danh sách.`,
            hint: "Danh sách hiện tại đã gỡ tệp vừa xóa. Bấm Thử lại để đồng bộ đầy đủ với máy chủ.",
          });
          setFileActionSuccessMessage(
            `Đã xóa tệp "${file.originalName}" khỏi hồ sơ, đang chờ đồng bộ lại danh sách từ máy chủ.`,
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
    [refreshSubmissionFilesOnly],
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
  }, [performSave, syncSubmissionLinks]);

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
    [loadVersions, syncSubmissionLinks],
  );

  const handleJumpToSection = useCallback((sectionId: string) => {
    const element = document.getElementById(sectionId);
    if (element !== null) {
      element.scrollIntoView({ behavior: "smooth", block: "start" });
      const firstControl = element.querySelector<HTMLElement>(
        'input:not([tabindex="-1"]):not([disabled]), textarea:not([disabled]), button:not([disabled])',
      );
      firstControl?.focus();
    }
  }, []);

  if (loadState.status === "loading") {
    return (
      <div className="space-y-6">
        <LoadingSkeleton variant="lines" count={3} label="Đang mở không gian soạn hồ sơ dự thi" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <LoadingSkeleton variant="lines" count={8} label="Đang tải nội dung hồ sơ" />
          <LoadingSkeleton variant="lines" count={4} label="Đang tải kiểm tra và phiên bản" />
        </div>
      </div>
    );
  }

  if (loadState.status === "not_found") {
    return (
      <NotFoundState
        title="Không tìm thấy hồ sơ dự thi"
        description="Hồ sơ không tồn tại hoặc bạn không phải thành viên đang hoạt động của đội thi này."
        action={
          <Link
            href={{ pathname: "/teams" }}
            className="inline-flex min-h-touch items-center rounded-md bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover"
          >
            Về danh sách đội thi
          </Link>
        }
      />
    );
  }

  if (loadState.status === "unavailable") {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <nav aria-label="Đường dẫn" className="text-sm text-muted">
          <Link
            href={{ pathname: `/teams/${loadState.team.teamId}` }}
            className="inline-flex min-h-touch items-center text-primary underline underline-offset-2 hover:text-primary-hover md:min-h-target"
          >
            ← Quay lại Không gian đội {loadState.team.name}
          </Link>
        </nav>
        <div className="space-y-4 rounded-lg border border-border bg-surface p-6 shadow-sm">
          <div className="space-y-1">
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">
              {loadState.team.competition.title}
            </p>
            <h1 className="text-2xl font-semibold text-text">Chưa thể mở soạn hồ sơ vòng này</h1>
          </div>
          <p className="text-base text-text">{loadState.message}</p>
          <p className="text-sm text-muted">{loadState.hint}</p>
          <div className="pt-1">
            <Link
              href={{ pathname: `/teams/${loadState.team.teamId}` }}
              className="inline-flex min-h-touch items-center rounded-md bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover"
            >
              Quay lại Không gian đội
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (loadState.status === "error") {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <ErrorAlert
          title="Không thể mở không gian soạn bài"
          message={loadState.message}
          hint={loadState.hint}
          correlationId={loadState.correlationId}
          onRetry={
            loadState.isUnauthenticated
              ? undefined
              : () => {
                  setLoadState({ status: "loading" });
                  setReloadNonce((n) => n + 1);
                }
          }
        />
        {loadState.isUnauthenticated && (
          <Link
            // Quay lại đúng trang soạn hồ sơ sau khi đăng nhập.
            href={{
              pathname: "/login",
              query: { returnTo: `/teams/${teamId}/submissions/${roundId}` },
            }}
            className="inline-flex min-h-touch items-center rounded-md bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover"
          >
            Đăng nhập lại
          </Link>
        )}
      </div>
    );
  }

  const { team, submission } = loadState;
  const linkErrors = validateLinkValues(content.linkValues);
  const hasValidationErrors = Object.keys(linkErrors).length > 0;
  const hasUnsavedChanges = !areDraftContentsEqual(content, serverContent);
  const isSavingDraft = saveUiState.phase === "saving";
  const roundLabel =
    team.currentRound?.id === roundId
      ? `Vòng ${team.currentRound.seq}: ${team.currentRound.name}`
      : "Hồ sơ vòng thi";

  return (
    <div className="space-y-6">
      <SubmissionWorkspaceHeader
        team={team}
        submission={submission}
        roundLabel={roundLabel}
        saveUiState={saveUiState}
        editable={editability.editable}
        restoringVersion={restoringVersion}
        hasValidationErrors={hasValidationErrors}
        reloadingLatest={reloadingLatest}
        onManualSave={() => {
          void performSave("MANUAL");
        }}
        onReloadLatest={() => {
          void handleReloadLatest();
        }}
      />

      {/* Biểu ngữ trạng thái quan trọng (hết phiên, xung đột, bản nháp cục bộ, chỉ đọc, dung lượng lớn) */}
      <div className="space-y-3">
        {sessionExpired && (
          <ErrorAlert
            title="Phiên đăng nhập đã hết hạn"
            message="Không thể đồng bộ hồ sơ lên máy chủ vì phiên làm việc đã kết thúc."
            hint="Nội dung chưa lưu vẫn được giữ cục bộ trên trình duyệt này. Đăng nhập lại rồi mở lại trang để khôi phục."
          />
        )}

        {saveUiState.phase === "conflict" && (
          <VersionConflictBanner
            currentVersion={saveUiState.currentVersion}
            recoveryVersion={saveUiState.recoveryVersion}
            reloading={reloadingLatest}
            onReloadLatest={() => {
              void handleReloadLatest();
            }}
            onOpenVersionHistory={() => setActiveTab("versions")}
          />
        )}

        {saveUiState.phase === "version_limit_reached" && (
          <div
            role="alert"
            data-testid="version-limit-banner"
            className="flex flex-col gap-3 rounded-lg border border-warning-strong bg-warning-subtle p-4 text-text"
          >
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface text-warning-strong"
              >
                <Icon name="alert" className="size-4" />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-semibold text-warning">
                  Hồ sơ đã đạt giới hạn phiên bản lưu trữ trên máy chủ
                </p>
                <p className="text-sm text-text">{saveUiState.message}</p>
                <p className="text-sm text-muted">
                  {saveUiState.hint} Nội dung bạn đang soạn vẫn được giữ an toàn trên trình duyệt
                  này (không tạo thêm bản khôi phục trên máy chủ và không xóa lịch sử cũ). Hãy sao
                  lưu nội dung cục bộ hoặc tải lại bản mới nhất để tiếp tục bằng tự lưu.
                </p>
              </div>
            </div>
          </div>
        )}

        {restoringVersion !== null && (
          <div
            role="status"
            aria-live="polite"
            data-testid="restoring-banner"
            className="flex items-start gap-2.5 rounded-lg border border-primary/35 bg-primary-subtle p-3.5 text-sm text-primary-hover"
          >
            <Icon name="spinner" className="mt-0.5 size-4 shrink-0" />
            <span>
              Đang khôi phục nội dung từ phiên bản #{restoringVersion} — tạm khóa chỉnh sửa để bảo
              toàn dữ liệu.
            </span>
          </div>
        )}

        {localRecoveryOffer !== null &&
          saveUiState.phase !== "conflict" &&
          saveUiState.phase !== "version_limit_reached" && (
            <LocalRecoveryBanner
              snapshot={localRecoveryOffer}
              serverVersion={submission.currentVersion}
              onRestoreLocal={handleRestoreLocalOffer}
              onDiscardLocal={handleDiscardLocalOffer}
            />
          )}

        {!editability.editable && editability.reason !== null && (
          <div
            role="status"
            data-testid="readonly-banner"
            className="flex items-start gap-2.5 rounded-lg border border-border bg-surface-sunken p-4 text-sm text-text"
          >
            <Icon name="lock" className="mt-0.5 size-4 shrink-0 text-muted" />
            <span>{editability.reason}</span>
          </div>
        )}

        {saveUiState.phase === "payload_too_large" && (
          <ErrorAlert
            title="Bản nháp vượt quá dung lượng cho phép"
            message={saveUiState.message}
            hint="Rút gọn bớt nội dung văn bản hoặc chuyển tài liệu dài sang đường dẫn công khai ở Phần 3 rồi lưu lại. Bản nháp cục bộ vẫn còn nguyên."
          />
        )}

        {saveUiState.phase === "error" && !sessionExpired && (
          <ErrorAlert
            blocking={false}
            title="Lưu bản nháp chưa thành công"
            message={saveUiState.message}
            hint={saveUiState.hint}
            onRetry={
              editability.editable
                ? () => {
                    void performSave("MANUAL");
                  }
                : undefined
            }
            retryLabel="Thử lưu lại"
          />
        )}
      </div>

      {/* Bố cục chính 2 cột desktop-first: Soạn thảo rộng rãi bên trái + Thanh công cụ dính bên phải */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          <SubmissionEditorFields
            content={content}
            serverLinks={submission.links}
            files={submission.files}
            fieldLocks={submission.fieldLocks}
            currentUserId={currentUserId}
            activeOwnLockField={activeOwnLockField}
            linkErrors={linkErrors}
            editable={
              editability.editable && saveUiState.phase !== "conflict" && restoringVersion === null
            }
            filesEditable={editability.editable && restoringVersion === null}
            filesEditabilityReason={editability.reason}
            lockNotice={lockNotice}
            fileState={{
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
            }}
            onFieldChange={handleFieldChange}
            onLinkChange={handleLinkChange}
            onFieldFocus={handleFieldFocus}
            onFieldBlur={handleFieldBlur}
            onUploadFile={handleUploadFile}
            onFileValidationError={handleClientFileValidationError}
            onClearFileUploadFeedback={handleClearFileUploadFeedback}
            onRefreshFiles={async () => {
              await refreshSubmissionFilesOnly();
            }}
            onDownloadFile={handleDownloadFile}
            onDeleteFile={handleDeleteFile}
          />
        </div>

        <aside
          aria-label="Hạn nộp, kiểm tra tiền nộp và lịch sử phiên bản"
          className="space-y-4 lg:sticky lg:top-6"
        >
          <CountdownTimer
            deadline={submission.deadlineAt}
            serverTime={serverNowIso}
            label="Hạn nộp vòng thi"
            expiredDescription={`Đã qua mốc ${formatVietnamDateTime(submission.deadlineAt)} theo giờ máy chủ.`}
          />

          <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-sm">
            <div
              role="tablist"
              aria-label="Công cụ hồ sơ"
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                  event.preventDefault();
                  setActiveTab((prev) => (prev === "preflight" ? "versions" : "preflight"));
                }
              }}
              className="grid grid-cols-2 border-b border-border bg-surface-page"
            >
              <button
                type="button"
                role="tab"
                id="tab-preflight"
                aria-selected={activeTab === "preflight"}
                aria-controls="panel-preflight"
                onClick={() => setActiveTab("preflight")}
                className={`min-h-touch border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors ${
                  activeTab === "preflight"
                    ? "border-primary bg-surface text-primary"
                    : "border-transparent text-muted hover:text-text"
                }`}
              >
                Kiểm tra &amp; Nộp bài
              </button>
              <button
                type="button"
                role="tab"
                id="tab-versions"
                aria-selected={activeTab === "versions"}
                aria-controls="panel-versions"
                onClick={() => setActiveTab("versions")}
                className={`min-h-touch border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors ${
                  activeTab === "versions"
                    ? "border-primary bg-surface text-primary"
                    : "border-transparent text-muted hover:text-text"
                }`}
              >
                Lịch sử ({versionsTotal > 0 ? versionsTotal : submission.currentVersion})
              </button>
            </div>

            <div className="p-4 sm:p-5">
              {activeTab === "preflight" ? (
                <div role="tabpanel" id="panel-preflight" aria-labelledby="tab-preflight">
                  <PreflightSubmitPanel
                    team={team}
                    submissionStatus={submission.status}
                    currentVersion={submission.currentVersion}
                    submittedVersion={submission.submittedVersion}
                    files={submission.files}
                    filesChangedAfterPreflight={filesChangedAfterPreflight}
                    hasUnsavedChanges={hasUnsavedChanges}
                    isSavingDraft={isSavingDraft}
                    restoringVersion={restoringVersion}
                    hasValidationErrors={hasValidationErrors}
                    preflightResult={preflightResult}
                    preflightLoading={preflightLoading}
                    preflightError={preflightError}
                    submitLoading={submitLoading}
                    submitError={submitError}
                    submitSuccessMessage={submitSuccessMessage}
                    onRunPreflight={handleRunPreflight}
                    onSubmitOfficial={handleSubmitOfficial}
                    onJumpToSection={handleJumpToSection}
                  />
                </div>
              ) : (
                <div role="tabpanel" id="panel-versions" aria-labelledby="tab-versions">
                  <VersionHistoryPanel
                    versions={versions}
                    page={versionsPage}
                    totalPages={versionsTotalPages}
                    total={versionsTotal}
                    loading={versionsLoading}
                    error={versionsError}
                    restoreFeedback={restoreFeedback}
                    currentVersion={submission.currentVersion}
                    submittedVersion={submission.submittedVersion}
                    editable={editability.editable}
                    hasUnsavedChanges={hasUnsavedChanges}
                    restoringVersion={restoringVersion}
                    onPageChange={(nextPage) => {
                      void loadVersions(submission.submissionId, nextPage);
                    }}
                    onRefresh={() => {
                      void loadVersions(submission.submissionId, versionsPage);
                    }}
                    onRestore={handleRestoreVersion}
                  />
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
