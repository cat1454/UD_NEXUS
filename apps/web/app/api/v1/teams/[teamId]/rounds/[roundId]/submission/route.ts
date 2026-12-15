import { apiRoute } from "@/lib/api/route";
import { defaultSubmissionDeps } from "@/lib/submissions/deps";
import {
  initRoundSubmissionEndpoint,
  openRoundSubmissionEndpoint,
} from "@/lib/submissions/endpoints";
import {
  createInitRoundSubmissionHandler,
  createOpenRoundSubmissionHandler,
} from "@/lib/submissions/handlers";

// API-28 (T-055): Mở hồ sơ dự thi của vòng (GET thuần đọc).
export const GET = apiRoute(
  openRoundSubmissionEndpoint,
  createOpenRoundSubmissionHandler(defaultSubmissionDeps),
);

// API-167 (T-055): Khởi tạo bản nháp DRAFT idempotent cho (teamId, roundId).
export const POST = apiRoute(
  initRoundSubmissionEndpoint,
  createInitRoundSubmissionHandler(defaultSubmissionDeps),
);
