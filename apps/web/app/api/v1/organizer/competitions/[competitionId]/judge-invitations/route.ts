import { invitationApiRoute } from "@/lib/invitations/privacy";
import {
  createJudgeInvitationsDeps,
  createJudgeInvitationsHandler,
} from "@/lib/invitations/create-judge";
import { createJudgeInvitationsEndpoint } from "@/lib/invitations/create-judge-contract";
import { defaultRateLimitDeps } from "@/lib/security/deps";
import { withIpRateLimit } from "@/lib/security/rate-limit";

export const POST = invitationApiRoute(
  createJudgeInvitationsEndpoint,
  withIpRateLimit(
    { name: "judge_invitation_create", limit: 10, windowSeconds: 60 },
    createJudgeInvitationsHandler(createJudgeInvitationsDeps),
    defaultRateLimitDeps,
  ),
);
