import { apiRoute } from "@/lib/api/route";
import {
  acceptInvitationDeps,
  createAcceptReceivedInvitationHandler,
} from "@/lib/invitations/accept";
import { acceptReceivedInvitationEndpoint } from "@/lib/invitations/endpoints";

export const POST = apiRoute(
  acceptReceivedInvitationEndpoint,
  createAcceptReceivedInvitationHandler(acceptInvitationDeps),
);
