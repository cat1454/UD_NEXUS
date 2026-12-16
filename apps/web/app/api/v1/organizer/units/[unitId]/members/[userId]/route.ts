import { apiRoute } from "@/lib/api/route";
import {
  createRevokeOrganizerMemberHandler,
  createUpdateOrganizerMemberHandler,
} from "@/lib/organizer/members/handlers";
import {
  revokeOrganizerMemberEndpoint,
  updateOrganizerMemberEndpoint,
} from "@/lib/organizer/members/endpoints";

export const PATCH = apiRoute(updateOrganizerMemberEndpoint, createUpdateOrganizerMemberHandler());
export const DELETE = apiRoute(revokeOrganizerMemberEndpoint, createRevokeOrganizerMemberHandler());
