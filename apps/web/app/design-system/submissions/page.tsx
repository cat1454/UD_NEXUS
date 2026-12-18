// Trang mẫu cô lập cho SC-10 (không truy vấn CSDL hay tài khoản thật, giống /design-system/shell):
// dùng để kiểm thử E2E Playwright luồng đã đăng nhập (giữ phản hồi API-33, 409 VERSION_LIMIT_REACHED,
// X-Submission-Version của API-35) và quét WCAG 2.2 AA trên CI không có PostgreSQL.
import type { Metadata } from "next";

import { AppShell } from "@/components/shell/app-shell";
import type { Viewer } from "@/components/shell/navigation";
import { SubmissionWorkspace } from "@/components/submissions/submission-workspace";

export const metadata: Metadata = {
  title: "Bản xem trước soạn hồ sơ · UD_NEXUS",
  robots: { index: false, follow: false },
};

const PREVIEW_VIEWER: Viewer = {
  system: "STUDENT",
  suspended: false,
  organizer: false,
  judge: false,
  mentor: false,
  advisor: false,
  researchUnit: false,
};

const PREVIEW_TEAM_ID = "01950000-0000-7000-8000-000000000101";
const PREVIEW_ROUND_ID = "01950000-0000-7000-8000-000000000201";
const PREVIEW_USER_ID = "01950000-0000-7000-8000-000000000301";
const PREVIEW_SERVER_NOW = "2026-12-16T12:00:00.000Z";

export default function SubmissionWorkspacePreviewPage() {
  return (
    <AppShell
      viewer={PREVIEW_VIEWER}
      previewPath={`/teams/${PREVIEW_TEAM_ID}/submissions/${PREVIEW_ROUND_ID}`}
    >
      <SubmissionWorkspace
        teamId={PREVIEW_TEAM_ID}
        roundId={PREVIEW_ROUND_ID}
        currentUserId={PREVIEW_USER_ID}
        serverNowIso={PREVIEW_SERVER_NOW}
        autosaveDebounceMs={400}
      />
    </AppShell>
  );
}
