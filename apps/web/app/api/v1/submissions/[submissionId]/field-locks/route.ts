import { apiRoute } from "@/lib/api/route";
import { defaultSubmissionDeps } from "@/lib/submissions/deps";
import { acquireSubmissionFieldLockEndpoint } from "@/lib/submissions/endpoints";
import { createAcquireSubmissionFieldLockHandler } from "@/lib/submissions/handlers";

// API-30 (T-055): Giữ hoặc gia hạn khóa chỉnh sửa theo trường trên Redis (TTL 60 giây).
export const POST = apiRoute(
  acquireSubmissionFieldLockEndpoint,
  createAcquireSubmissionFieldLockHandler(defaultSubmissionDeps),
);
