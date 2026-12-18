import { defaultAdminOrganizerUnitDeps } from "@/lib/admin/organizer-units/deps";
import { listAdminOrganizerUnitsEndpoint } from "@/lib/admin/organizer-units/endpoints";
import { createListAdminOrganizerUnitsHandler } from "@/lib/admin/organizer-units/handlers";
import { apiRoute } from "@/lib/api/route";

export const GET = apiRoute(
  listAdminOrganizerUnitsEndpoint,
  createListAdminOrganizerUnitsHandler(defaultAdminOrganizerUnitDeps),
);
