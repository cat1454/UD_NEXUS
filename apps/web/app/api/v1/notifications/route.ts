import { apiRoute } from "@/lib/api/route";
import { defaultNotificationDeps } from "@/lib/notifications/deps";
import { listNotificationsEndpoint } from "@/lib/notifications/endpoints";
import { createListNotificationsHandler } from "@/lib/notifications/handlers";

// API-73 (T-044)
export const GET = apiRoute(
  listNotificationsEndpoint,
  createListNotificationsHandler(defaultNotificationDeps),
);
