import { apiRoute } from "@/lib/api/route";
import { defaultSavedConnectionDeps } from "@/lib/saved-connections/deps";
import {
  listSavedMessagesEndpoint,
  sendSavedMessageEndpoint,
} from "@/lib/saved-connections/endpoints";
import {
  createListSavedMessagesHandler,
  createSendSavedMessageHandler,
} from "@/lib/saved-connections/handlers";

// API-54 (T-100)
export const GET = apiRoute(
  listSavedMessagesEndpoint,
  createListSavedMessagesHandler(defaultSavedConnectionDeps),
);
export const POST = apiRoute(
  sendSavedMessageEndpoint,
  createSendSavedMessageHandler(defaultSavedConnectionDeps),
);
