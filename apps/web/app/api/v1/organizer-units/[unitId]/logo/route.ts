import { apiRoute } from "@/lib/api/route";
import { organizerUnitDeps } from "@/lib/organizer/units/deps";
import { getUnitLogoEndpoint } from "@/lib/organizer/units/file-endpoints";
import { createGetUnitLogoHandler } from "@/lib/organizer/units/file-handlers";

export const runtime = "nodejs";

export const GET = apiRoute(getUnitLogoEndpoint, createGetUnitLogoHandler(organizerUnitDeps));
