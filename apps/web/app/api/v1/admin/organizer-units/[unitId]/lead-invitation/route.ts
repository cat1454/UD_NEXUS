import { RATE_LIMIT_RULES } from "@ud-nexus/core";

import { defaultAdminOrganizerUnitDeps } from "@/lib/admin/organizer-units/deps";
import { inviteUnitLeadEndpoint } from "@/lib/admin/organizer-units/endpoints";
import { createInviteUnitLeadHandler } from "@/lib/admin/organizer-units/grant";
import { apiRoute } from "@/lib/api/route";
import { accountWritePreflight } from "@/lib/auth/account-preflight";
import { defaultRateLimitDeps } from "@/lib/security/deps";

export const POST = apiRoute(
  inviteUnitLeadEndpoint,
  createInviteUnitLeadHandler(defaultAdminOrganizerUnitDeps),
  {
    beforeBody: accountWritePreflight(RATE_LIMIT_RULES.unitInvitation, {
      prisma: defaultAdminOrganizerUnitDeps.prisma,
      now: defaultAdminOrganizerUnitDeps.now,
      limiter: defaultRateLimitDeps.limiter,
    }),
  },
);
