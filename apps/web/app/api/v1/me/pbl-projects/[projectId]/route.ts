import { apiRoute } from "@/lib/api/route";
import { defaultMeDeps } from "@/lib/me/deps";
import { deletePblProjectEndpoint, updatePblProjectEndpoint } from "@/lib/me/profile-endpoints";
import {
  createDeletePblProjectHandler,
  createUpdatePblProjectHandler,
} from "@/lib/me/profile-handlers";

// API-10 (T-050)
export const PATCH = apiRoute(
  updatePblProjectEndpoint,
  createUpdatePblProjectHandler(defaultMeDeps),
);

export const DELETE = apiRoute(
  deletePblProjectEndpoint,
  createDeletePblProjectHandler(defaultMeDeps),
);
