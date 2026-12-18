import { defaultAdminOrganizerUnitDeps } from "@/lib/admin/organizer-units/deps";
import { reviewAdminOrganizerUnitEndpoint } from "@/lib/admin/organizer-units/endpoints";
import { createReviewAdminOrganizerUnitHandler } from "@/lib/admin/organizer-units/handlers";
import { apiRoute } from "@/lib/api/route";

export const PATCH = apiRoute(
  reviewAdminOrganizerUnitEndpoint,
  createReviewAdminOrganizerUnitHandler(defaultAdminOrganizerUnitDeps),
);
