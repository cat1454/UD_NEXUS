import { apiRoute } from "@/lib/api/route";
import { createCompetitionOrganizerInvitationHandler } from "@/lib/invitations/create-competition-organizer";
import { createCompetitionOrganizerInvitationEndpoint } from "@/lib/organizer/competition-organizers/endpoints";
import { defaultRateLimitDeps } from "@/lib/security/deps";
import { withIpRateLimit } from "@/lib/security/rate-limit";

export const POST = apiRoute(
  createCompetitionOrganizerInvitationEndpoint,
  withIpRateLimit(
    { name: "competition_organizer_invitation_create", limit: 10, windowSeconds: 60 },
    createCompetitionOrganizerInvitationHandler(),
    defaultRateLimitDeps,
  ),
);
