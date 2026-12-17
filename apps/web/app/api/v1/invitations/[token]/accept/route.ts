import {
  acceptInvitationDeps,
  createAcceptOrganizerInvitationHandler,
} from "@/lib/invitations/accept";
import { acceptOrganizerInvitationEndpoint } from "@/lib/invitations/endpoints";
import { invitationApiRoute } from "@/lib/invitations/privacy";

export const POST = invitationApiRoute(
  acceptOrganizerInvitationEndpoint,
  createAcceptOrganizerInvitationHandler(acceptInvitationDeps),
);
