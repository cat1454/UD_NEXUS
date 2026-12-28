import { apiRoute } from "@/lib/api/route";
import { organizerUnitDeps } from "@/lib/organizer/units/deps";
import { getUnitEvidenceEndpoint } from "@/lib/organizer/units/file-endpoints";
import { createGetUnitEvidenceHandler } from "@/lib/organizer/units/file-handlers";

export const runtime = "nodejs";

export const GET = apiRoute(
  getUnitEvidenceEndpoint,
  createGetUnitEvidenceHandler(organizerUnitDeps),
);
