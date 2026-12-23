import { RATE_LIMIT_RULES } from "@ud-nexus/core";

import { apiRoute } from "@/lib/api/route";
import {
  createOrganizerInvitationDeps,
  createOrganizerInvitationHandler,
} from "@/lib/invitations/create";
import { createOrganizerInvitationEndpoint } from "@/lib/invitations/create-contract";
import { accountWritePreflight } from "@/lib/auth/account-preflight";
import { defaultRateLimitDeps } from "@/lib/security/deps";

export const POST = apiRoute(
  createOrganizerInvitationEndpoint,
  createOrganizerInvitationHandler(createOrganizerInvitationDeps),
  {
    beforeBody: accountWritePreflight(RATE_LIMIT_RULES.unitInvitation, {
      prisma: createOrganizerInvitationDeps.prisma,
      now: createOrganizerInvitationDeps.now,
      limiter: defaultRateLimitDeps.limiter,
    }),
  },
);
