import { defaultAdminOrganizerUnitDeps } from "@/lib/admin/organizer-units/deps";
import { suspendOrganizerUnitEndpoint } from "@/lib/admin/organizer-units/endpoints";
import { createSuspendOrganizerUnitHandler } from "@/lib/admin/organizer-units/suspension";
import { apiRoute } from "@/lib/api/route";

export const PUT = apiRoute(
  suspendOrganizerUnitEndpoint,
  createSuspendOrganizerUnitHandler(defaultAdminOrganizerUnitDeps),
);
