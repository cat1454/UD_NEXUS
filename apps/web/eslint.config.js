import { appBoundaries } from "@ud-nexus/eslint-config/boundaries";
import { allowLongFiles } from "@ud-nexus/eslint-config/file-size";
import config from "@ud-nexus/eslint-config/next";

// Tệp dài có từ trước. Không thêm tệp mới vào đây; tách xong tệp nào thì xóa dòng đó.
const LONG_FILES = [
  "components/admin/admin-email-domains-view.tsx",
  "components/admin/admin-units-view.tsx",
  "components/competitions/competition-detail-view.tsx",
  "components/competitions/competition-portal.tsx",
  "components/drop/registration.tsx",
  "components/feed/feed-view.tsx",
  "components/judging/judge-assignments-view.tsx",
  "components/me/competency-profile-view.tsx",
  "components/organizer/competition-create-form.tsx",
  "components/results/publishing-screen.tsx",
  "components/teams/team-workspace-view.tsx",
  "lib/mentoring/mentor-handlers.ts",
  "lib/organizer/competitions/handlers.ts",
  "lib/submissions/api-client.ts",
  "lib/submissions/handlers.ts",
  "lib/teams/handlers.ts",
];

const webConfig = [
  ...config,
  ...appBoundaries("web"),
  allowLongFiles(LONG_FILES),
  { ignores: ["playwright-report/**", "test-results/**"] },
];

export default webConfig;
