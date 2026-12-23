// Trang mẫu cô lập cho SC-28 (không truy vấn CSDL hay tài khoản thật, giống /design-system/submissions):
// dùng để kiểm thử E2E Playwright và quét WCAG 2.2 AA trên CI không có PostgreSQL.
import type { Metadata } from "next";
import { Suspense } from "react";

import { JudgeCouncilWorkspace } from "@/components/judges/judge-council-workspace";
import { AppShell } from "@/components/shell/app-shell";
import type { Viewer } from "@/components/shell/navigation";

export const metadata: Metadata = {
  title: "Bản xem trước Hội đồng chấm",
  robots: { index: false, follow: false },
};

const PREVIEW_VIEWER: Viewer = {
  system: "STAFF",
  suspended: false,
  organizer: true,
  judge: false,
  mentor: false,
  advisor: false,
  researchUnit: false,
};

const PREVIEW_COMPETITION_ID = "01950000-0000-7000-8000-000000000901";
const PREVIEW_SERVER_NOW = "2026-12-19T05:00:00.000Z";

export default function JudgeCouncilPreviewPage() {
  return (
    <AppShell
      viewer={PREVIEW_VIEWER}
      previewPath={`/organizer/competitions/${PREVIEW_COMPETITION_ID}/judges`}
    >
      {/* Trang dựng tĩnh, còn màn này đọc bộ lọc từ đường dẫn. */}
      <Suspense>
        <JudgeCouncilWorkspace
          competitionId={PREVIEW_COMPETITION_ID}
          serverNowIso={PREVIEW_SERVER_NOW}
        />
      </Suspense>
    </AppShell>
  );
}
