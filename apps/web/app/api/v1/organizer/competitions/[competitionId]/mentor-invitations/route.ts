import { apiRoute } from "@/lib/api/route";
import {
  createMentorInvitationsDeps,
  createMentorInvitationsHandler,
} from "@/lib/invitations/create-mentor";
import { createMentorInvitationsEndpoint } from "@/lib/invitations/create-mentor-contract";
import { defaultRateLimitDeps } from "@/lib/security/deps";
import { withIpRateLimit } from "@/lib/security/rate-limit";

export const POST = apiRoute(
  createMentorInvitationsEndpoint,
  withIpRateLimit(
    { name: "mentor_invitation_create", limit: 10, windowSeconds: 60 },
    createMentorInvitationsHandler(createMentorInvitationsDeps),
    defaultRateLimitDeps,
  ),
);
