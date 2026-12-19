import { apiRoute } from "@/lib/api/route";
import { defaultMeDeps } from "@/lib/me/deps";
import { createPblProjectEndpoint } from "@/lib/me/profile-endpoints";
import { createCreatePblProjectHandler } from "@/lib/me/profile-handlers";

// API-09 (T-050)
export const POST = apiRoute(
  createPblProjectEndpoint,
  createCreatePblProjectHandler(defaultMeDeps),
);
