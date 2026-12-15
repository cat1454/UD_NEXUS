import { apiRoute } from "@/lib/api/route";
import { defaultDropDeps } from "@/lib/drop/deps";
import {
  deleteRegistrationEndpoint,
  getMyRegistrationEndpoint,
  updateRegistrationEndpoint,
} from "@/lib/drop/endpoints";
import {
  createDeleteRegistrationHandler,
  createGetMyRegistrationHandler,
  createUpdateRegistrationHandler,
} from "@/lib/drop/handlers";

// API-49, API-47, API-48 (T-067)
export const GET = apiRoute(
  getMyRegistrationEndpoint,
  createGetMyRegistrationHandler(defaultDropDeps),
);
export const PATCH = apiRoute(
  updateRegistrationEndpoint,
  createUpdateRegistrationHandler(defaultDropDeps),
);
export const DELETE = apiRoute(
  deleteRegistrationEndpoint,
  createDeleteRegistrationHandler(defaultDropDeps),
);
