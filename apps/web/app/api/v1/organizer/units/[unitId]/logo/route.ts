import { apiRoute } from "@/lib/api/route";
import { organizerUnitDeps } from "@/lib/organizer/units/deps";
import {
  deleteUnitLogoEndpoint,
  uploadUnitLogoEndpoint,
} from "@/lib/organizer/units/file-endpoints";
import {
  createDeleteUnitLogoHandler,
  createUploadUnitLogoHandler,
} from "@/lib/organizer/units/file-handlers";
import { unitProfilePreflight } from "@/lib/organizer/units/preflight";

export const runtime = "nodejs";

export const PUT = apiRoute(
  uploadUnitLogoEndpoint,
  createUploadUnitLogoHandler(organizerUnitDeps),
  {
    beforeBody: unitProfilePreflight,
  },
);
export const DELETE = apiRoute(
  deleteUnitLogoEndpoint,
  createDeleteUnitLogoHandler(organizerUnitDeps),
);
