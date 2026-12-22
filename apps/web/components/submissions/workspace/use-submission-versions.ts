// Lịch sử phiên bản của hồ sơ (API-32).
import { useCallback, useState } from "react";

import {
  fetchSubmissionVersions,
  isSubmissionApiClientError,
  type SubmissionVersionItem,
} from "@/lib/submissions/api-client";

import type { WorkspaceSession } from "./use-workspace-session";
import type { WorkspaceError } from "./types";

const VERSIONS_PAGE_SIZE = 15;

export function useSubmissionVersions(session: WorkspaceSession) {
  const { mountedRef, setSessionExpired } = session;

  const [versions, setVersions] = useState<readonly SubmissionVersionItem[]>([]);
  const [versionsPage, setVersionsPage] = useState(1);
  const [versionsTotalPages, setVersionsTotalPages] = useState(1);
  const [versionsTotal, setVersionsTotal] = useState(0);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState<WorkspaceError | null>(null);

  const loadVersions = useCallback(
    async (submissionId: string, page: number) => {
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
    },
    [mountedRef, setSessionExpired],
  );

  return {
    versions,
    versionsPage,
    versionsTotalPages,
    versionsTotal,
    versionsLoading,
    versionsError,
    loadVersions,
  };
}

export type SubmissionVersions = ReturnType<typeof useSubmissionVersions>;
export type LoadVersions = SubmissionVersions["loadVersions"];
