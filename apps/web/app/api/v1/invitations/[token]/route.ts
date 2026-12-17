import { invitationApiRoute } from "@/lib/invitations/privacy";
import { previewOrganizerInvitationEndpoint } from "@/lib/invitations/endpoints";
import { previewOrganizerInvitation } from "@/lib/invitations/preview";
import { withIpRateLimit } from "@/lib/security/rate-limit";
import { defaultRateLimitDeps } from "@/lib/security/deps";
export const GET = invitationApiRoute(
  previewOrganizerInvitationEndpoint,
  withIpRateLimit(
    { name: "invitation_preview", limit: 30, windowSeconds: 60 },
    previewOrganizerInvitation,
    defaultRateLimitDeps,
  ),
);
