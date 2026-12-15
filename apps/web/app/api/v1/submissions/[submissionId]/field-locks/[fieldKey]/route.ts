import { apiRoute } from "@/lib/api/route";
import { defaultSubmissionDeps } from "@/lib/submissions/deps";
import { releaseSubmissionFieldLockEndpoint } from "@/lib/submissions/endpoints";
import { createReleaseSubmissionFieldLockHandler } from "@/lib/submissions/handlers";

// API-31 (T-055): Nhả khóa chỉnh sửa theo trường trên Redis.
export const DELETE = apiRoute(
  releaseSubmissionFieldLockEndpoint,
  createReleaseSubmissionFieldLockHandler(defaultSubmissionDeps),
);
