import { apiRoute } from "@/lib/api/route";
import { revokeJudgeInvitationEndpoint } from "@/lib/judging/revoke-endpoint";
import {
  createRevokeJudgeInvitationHandler,
  revokeJudgeInvitationDeps,
} from "@/lib/judging/revoke-handler";

export const POST = apiRoute(
  revokeJudgeInvitationEndpoint,
  createRevokeJudgeInvitationHandler(revokeJudgeInvitationDeps),
);
