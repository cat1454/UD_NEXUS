import { apiRoute } from "@/lib/api/route";
import { defaultNotificationDeps } from "@/lib/notifications/deps";
import {
  createPushSubscriptionEndpoint,
  deletePushSubscriptionEndpoint,
} from "@/lib/notifications/endpoints";
import {
  createDeletePushSubscriptionHandler,
  createPushSubscriptionHandler,
} from "@/lib/notifications/push-handlers";

// API-76 (T-085)
export const POST = apiRoute(
  createPushSubscriptionEndpoint,
  createPushSubscriptionHandler(defaultNotificationDeps),
);
export const DELETE = apiRoute(
  deletePushSubscriptionEndpoint,
  createDeletePushSubscriptionHandler(defaultNotificationDeps),
);
