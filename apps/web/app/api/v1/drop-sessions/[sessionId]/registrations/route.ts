import { apiRoute } from "@/lib/api/route";
import { defaultDropDeps } from "@/lib/drop/deps";
import { createRegistrationEndpoint } from "@/lib/drop/endpoints";
import { createCreateRegistrationHandler } from "@/lib/drop/handlers";

// API-46 (T-067)
export const POST = apiRoute(
  createRegistrationEndpoint,
  createCreateRegistrationHandler(defaultDropDeps),
);
