import { apiRoute } from "@/lib/api/route";
import { organizerUnitDeps } from "@/lib/organizer/units/deps";
import { listParentUnitCandidatesEndpoint } from "@/lib/organizer/units/endpoints";
import { createListParentUnitCandidatesHandler } from "@/lib/organizer/units/handlers";

export const GET = apiRoute(
  listParentUnitCandidatesEndpoint,
  createListParentUnitCandidatesHandler(organizerUnitDeps),
);
