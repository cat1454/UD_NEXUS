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
import { unitProfilePreflight } from "@/lib/organizer/units/preflight";

export const runtime = "nodejs";

export const POST = apiRoute(
  createOrganizerUnitEndpoint,
  createCreateOrganizerUnitHandler(organizerUnitDeps),
  { beforeBody: unitProfilePreflight },
);
export const GET = apiRoute(
  listOrganizerUnitsEndpoint,
  createListOrganizerUnitsHandler(organizerUnitDeps),
);
