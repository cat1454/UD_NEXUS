import { RATE_LIMIT_RULES } from "@ud-nexus/core";

import { defaultAdminOrganizerUnitDeps } from "@/lib/admin/organizer-units/deps";
import {
  grantOrganizerUnitEndpoint,
  listAdminOrganizerUnitsEndpoint,
} from "@/lib/admin/organizer-units/endpoints";
import { createGrantOrganizerUnitHandler } from "@/lib/admin/organizer-units/grant";
import { createListAdminOrganizerUnitsHandler } from "@/lib/admin/organizer-units/handlers";
import { apiRoute } from "@/lib/api/route";
import { accountWritePreflight } from "@/lib/auth/account-preflight";
import { defaultRateLimitDeps } from "@/lib/security/deps";

export const GET = apiRoute(
  listAdminOrganizerUnitsEndpoint,
  createListAdminOrganizerUnitsHandler(defaultAdminOrganizerUnitDeps),
);

export const POST = apiRoute(
  grantOrganizerUnitEndpoint,
  createGrantOrganizerUnitHandler(defaultAdminOrganizerUnitDeps),
  {
    beforeBody: accountWritePreflight(RATE_LIMIT_RULES.unitInvitation, {
      prisma: defaultAdminOrganizerUnitDeps.prisma,
      now: defaultAdminOrganizerUnitDeps.now,
      limiter: defaultRateLimitDeps.limiter,
    }),
  },
);
