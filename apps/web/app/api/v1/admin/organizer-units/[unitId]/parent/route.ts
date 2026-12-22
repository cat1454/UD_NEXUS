import { defaultAdminOrganizerUnitDeps } from "@/lib/admin/organizer-units/deps";
import { attachParentUnitEndpoint } from "@/lib/admin/organizer-units/endpoints";
import { createAttachParentUnitHandler } from "@/lib/admin/organizer-units/handlers";
import { apiRoute } from "@/lib/api/route";

export const PUT = apiRoute(
  attachParentUnitEndpoint,
  createAttachParentUnitHandler(defaultAdminOrganizerUnitDeps),
);
