import { apiRoute } from "@/lib/api/route";
import { defaultSubmissionDeps } from "@/lib/submissions/deps";
import { saveSubmissionDraftEndpoint } from "@/lib/submissions/endpoints";
import { createSaveSubmissionDraftHandler } from "@/lib/submissions/handlers";

// API-29 (T-055): Tự lưu bản nháp kèm bảo toàn bản xung đột thành LOCAL_RECOVERY.
export const PATCH = apiRoute(
  saveSubmissionDraftEndpoint,
  createSaveSubmissionDraftHandler(defaultSubmissionDeps),
);
