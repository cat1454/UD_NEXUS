import { apiRoute } from "@/lib/api/route";
import { organizerUnitDeps } from "@/lib/organizer/units/deps";
import { updateOrganizerUnitEndpoint } from "@/lib/organizer/units/endpoints";
import { createUpdateOrganizerUnitHandler } from "@/lib/organizer/units/handlers";

export const PATCH = apiRoute(
  updateOrganizerUnitEndpoint,
  createUpdateOrganizerUnitHandler(organizerUnitDeps),
);
