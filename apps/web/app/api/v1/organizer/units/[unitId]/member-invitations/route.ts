import { apiRoute } from "@/lib/api/route";
import {
  createOrganizerInvitationDeps,
  createOrganizerInvitationHandler,
} from "@/lib/invitations/create";
import { createOrganizerInvitationEndpoint } from "@/lib/invitations/create-contract";

export const POST = apiRoute(
  createOrganizerInvitationEndpoint,
  createOrganizerInvitationHandler(createOrganizerInvitationDeps),
);
