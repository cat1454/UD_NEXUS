import { apiRoute } from "@/lib/api/route";
import { organizerUnitDeps } from "@/lib/organizer/units/deps";
import {
  createOrganizerUnitEndpoint,
  listOrganizerUnitsEndpoint,
} from "@/lib/organizer/units/endpoints";
import {
  createCreateOrganizerUnitHandler,
  createListOrganizerUnitsHandler,
} from "@/lib/organizer/units/handlers";

export const POST = apiRoute(
  createOrganizerUnitEndpoint,
  createCreateOrganizerUnitHandler(organizerUnitDeps),
);
export const GET = apiRoute(
  listOrganizerUnitsEndpoint,
  createListOrganizerUnitsHandler(organizerUnitDeps),
);
