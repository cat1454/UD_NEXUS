// Khi đồng hồ chạm hạn nộp, hỏi lại máy chủ trước khi khóa hồ sơ và đồng bộ lại mốc giờ ước lượng.
import { useCallback } from "react";

import { openRoundSubmission } from "@/lib/submissions/api-client";

import { isDeadlinePassed } from "./submit-gate";
import type { WorkspaceSession } from "./use-workspace-session";

export function useDeadlineRecheck(
  session: WorkspaceSession,
  target: { readonly teamId: string; readonly roundId: string },
) {
  const { teamId, roundId } = target;
  const {
    mountedRef,
    submissionRef,
    setServerReportedDeadlinePassed,
    syncServerClock,
    updateSubmission,
  } = session;

  const handleDeadlineReached = useCallback(async () => {
    const expiredIso = submissionRef.current?.deadlineAt;
    if (expiredIso === undefined) return;
    try {
      const latest = await openRoundSubmission(teamId, roundId);
      if (!mountedRef.current) return;
      const now = syncServerClock();
      if (!isDeadlinePassed(latest.deadlineAt, now)) {
        updateSubmission((current) => ({ ...current, deadlineAt: latest.deadlineAt }));
        return;
      }
    } catch {
      // Không đọc được hạn mới thì coi như đã hết hạn; nút Làm mới sẽ đọc lại từ máy chủ.
      if (!mountedRef.current) return;
    }
    setServerReportedDeadlinePassed(true);
  }, [
    mountedRef,
    roundId,
    setServerReportedDeadlinePassed,
    submissionRef,
    syncServerClock,
    teamId,
    updateSubmission,
  ]);

  return handleDeadlineReached;
}
