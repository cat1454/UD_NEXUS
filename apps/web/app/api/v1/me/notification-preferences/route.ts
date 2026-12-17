import { apiRoute } from "@/lib/api/route";
import { defaultNotificationDeps } from "@/lib/notifications/deps";
import {
  getNotificationPreferencesEndpoint,
  updateNotificationPreferencesEndpoint,
} from "@/lib/notifications/endpoints";
import {
  createGetNotificationPreferencesHandler,
  createUpdateNotificationPreferencesHandler,
} from "@/lib/notifications/handlers";

// API-75 (T-044)
export const GET = apiRoute(
  getNotificationPreferencesEndpoint,
  createGetNotificationPreferencesHandler(defaultNotificationDeps),
);
export const PUT = apiRoute(
  updateNotificationPreferencesEndpoint,
  createUpdateNotificationPreferencesHandler(defaultNotificationDeps),
);
