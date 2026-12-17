import { RATE_LIMIT_RULES } from "@ud-nexus/core";

import { apiRoute } from "@/lib/api/route";
import { defaultRateLimitDeps } from "@/lib/security/deps";
import { defaultSubmissionDeps } from "@/lib/submissions/deps";
import { restoreSubmissionVersionEndpoint } from "@/lib/submissions/endpoints";
import { createRestoreSubmissionVersionHandler } from "@/lib/submissions/handlers";
import { submissionWritePreflight } from "@/lib/submissions/preflight";

// API-33 (T-055): Khôi phục một phiên bản cũ thành phiên bản mới trên đỉnh lịch sử.
// T-112: mỗi lần khôi phục tạo một phiên bản, nên giới hạn 10 lần/phút/tài khoản.
export const POST = apiRoute(
  restoreSubmissionVersionEndpoint,
  createRestoreSubmissionVersionHandler(defaultSubmissionDeps),
  {
    beforeBody: submissionWritePreflight(RATE_LIMIT_RULES.submissionRestore, {
      prisma: defaultSubmissionDeps.prisma,
      now: defaultSubmissionDeps.now,
      limiter: defaultRateLimitDeps.limiter,
    }),
  },
);
