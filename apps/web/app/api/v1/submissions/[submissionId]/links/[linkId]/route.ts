import { RATE_LIMIT_RULES } from "@ud-nexus/core";

import { apiRoute } from "@/lib/api/route";
import { accountWritePreflight } from "@/lib/auth/account-preflight";
import { defaultRateLimitDeps } from "@/lib/security/deps";
import { defaultSubmitDeps } from "@/lib/submissions/deps";
import { fixSubmissionLinkEndpoint } from "@/lib/submissions/endpoints";
import { createFixSubmissionLinkHandler } from "@/lib/submissions/link-fix";

export const PUT = apiRoute(
  fixSubmissionLinkEndpoint,
  createFixSubmissionLinkHandler(defaultSubmitDeps),
  {
    beforeBody: accountWritePreflight(RATE_LIMIT_RULES.submissionCheck, {
      prisma: defaultSubmitDeps.prisma,
      now: defaultSubmitDeps.now,
      limiter: defaultRateLimitDeps.limiter,
    }),
  },
);
