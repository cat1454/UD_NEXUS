import { RATE_LIMIT_RULES } from "@ud-nexus/core";

import { apiRoute } from "@/lib/api/route";
import { defaultRateLimitDeps } from "@/lib/security/deps";
import { defaultSubmissionDeps } from "@/lib/submissions/deps";
import { saveSubmissionDraftEndpoint } from "@/lib/submissions/endpoints";
import { createSaveSubmissionDraftHandler } from "@/lib/submissions/handlers";
import { submissionWritePreflight } from "@/lib/submissions/preflight";

// API-29 (T-055): Tự lưu bản nháp kèm bảo toàn bản xung đột thành LOCAL_RECOVERY.
// T-112: xác thực phiên và đếm 30 lần/phút/tài khoản trước khi đọc thân (4 MiB, tối đa 13 MiB khi rút ngắn hồ sơ cũ).
export const PATCH = apiRoute(
  saveSubmissionDraftEndpoint,
  createSaveSubmissionDraftHandler(defaultSubmissionDeps),
  {
    beforeBody: submissionWritePreflight(RATE_LIMIT_RULES.submissionDraft, {
      prisma: defaultSubmissionDeps.prisma,
      now: defaultSubmissionDeps.now,
      limiter: defaultRateLimitDeps.limiter,
    }),
  },
);
