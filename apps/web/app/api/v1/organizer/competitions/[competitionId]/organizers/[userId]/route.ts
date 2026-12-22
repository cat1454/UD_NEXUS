import { apiRoute } from "@/lib/api/route";
import {
  assignCompetitionOrganizerEndpoint,
  revokeCompetitionOrganizerEndpoint,
} from "@/lib/organizer/competition-organizers/endpoints";
import {
  createAssignCompetitionOrganizerHandler,
  createRevokeCompetitionOrganizerHandler,
} from "@/lib/organizer/competition-organizers/handlers";

export const PUT = apiRoute(
  assignCompetitionOrganizerEndpoint,
  createAssignCompetitionOrganizerHandler(),
);
export const DELETE = apiRoute(
  revokeCompetitionOrganizerEndpoint,
  createRevokeCompetitionOrganizerHandler(),
);
