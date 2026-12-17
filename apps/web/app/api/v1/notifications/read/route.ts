import { apiRoute } from "@/lib/api/route";
import { defaultNotificationDeps } from "@/lib/notifications/deps";
import { markNotificationsReadEndpoint } from "@/lib/notifications/endpoints";
import { createMarkNotificationsReadHandler } from "@/lib/notifications/handlers";

// API-74 (T-044)
export const POST = apiRoute(
  markNotificationsReadEndpoint,
  createMarkNotificationsReadHandler(defaultNotificationDeps),
);
