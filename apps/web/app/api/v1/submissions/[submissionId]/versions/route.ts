import { apiRoute } from "@/lib/api/route";
import { defaultSubmissionDeps } from "@/lib/submissions/deps";
import { listSubmissionVersionsEndpoint } from "@/lib/submissions/endpoints";
import { createListSubmissionVersionsHandler } from "@/lib/submissions/handlers";

// API-32 (T-055): Lịch sử phiên bản hồ sơ phân trang.
export const GET = apiRoute(
  listSubmissionVersionsEndpoint,
  createListSubmissionVersionsHandler(defaultSubmissionDeps),
);
