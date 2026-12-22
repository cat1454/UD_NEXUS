import type { Endpoint } from "@/lib/api/endpoint";

import { getDropRoomOutcomeEndpoint, submitDropChoiceEndpoint } from "./choice-endpoints";
import {
  createRegistrationEndpoint,
  deleteRegistrationEndpoint,
  getMyRegistrationEndpoint,
  listDropSessionsEndpoint,
  updateRegistrationEndpoint,
} from "./endpoints";
import { getDropRoomEndpoint } from "./room-endpoints";
import { trialEndpoint } from "./trial-endpoint";

export const dropApiEndpoints: readonly Endpoint[] = [
  submitDropChoiceEndpoint,
  getDropRoomOutcomeEndpoint,
  listDropSessionsEndpoint,
  createRegistrationEndpoint,
  updateRegistrationEndpoint,
  deleteRegistrationEndpoint,
  getMyRegistrationEndpoint,
  getDropRoomEndpoint,
  trialEndpoint,
];
