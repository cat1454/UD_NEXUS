import type { Endpoint } from "@/lib/api/endpoint";

import {
  createPushSubscriptionEndpoint,
  deletePushSubscriptionEndpoint,
  getNotificationPreferencesEndpoint,
  listNotificationsEndpoint,
  markNotificationsReadEndpoint,
  updateNotificationPreferencesEndpoint,
} from "./endpoints";

export const notificationsApiEndpoints: readonly Endpoint[] = [
  listNotificationsEndpoint,
  markNotificationsReadEndpoint,
  getNotificationPreferencesEndpoint,
  updateNotificationPreferencesEndpoint,
  createPushSubscriptionEndpoint,
  deletePushSubscriptionEndpoint,
];
