import { apiRoute } from "@/lib/api/route";
import { defaultSubmissionDeps } from "@/lib/submissions/deps";
import { restoreSubmissionVersionEndpoint } from "@/lib/submissions/endpoints";
import { createRestoreSubmissionVersionHandler } from "@/lib/submissions/handlers";

// API-33 (T-055): Khôi phục một phiên bản cũ thành phiên bản mới trên đỉnh lịch sử.
export const POST = apiRoute(
  restoreSubmissionVersionEndpoint,
  createRestoreSubmissionVersionHandler(defaultSubmissionDeps),
);
