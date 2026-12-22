import type { Endpoint } from "@/lib/api/endpoint";

import {
  closeSavedConnectionEndpoint,
  listSavedConnectionsEndpoint,
  listSavedMessagesEndpoint,
  listTakeawayCardsEndpoint,
  markSavedConnectionReadEndpoint,
  sendSavedMessageEndpoint,
} from "./endpoints";

export const savedConnectionsApiEndpoints: readonly Endpoint[] = [
  listTakeawayCardsEndpoint,
  listSavedConnectionsEndpoint,
  listSavedMessagesEndpoint,
  sendSavedMessageEndpoint,
  closeSavedConnectionEndpoint,
  markSavedConnectionReadEndpoint,
];
