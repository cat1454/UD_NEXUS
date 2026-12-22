import type { Endpoint } from "@/lib/api/endpoint";

import {
  createConsentsEndpoint,
  devLoginEndpoint,
  getSessionEndpoint,
  listDevAccountsEndpoint,
  logoutEndpoint,
  oidcCallbackEndpoint,
  oidcStartEndpoint,
} from "./endpoints";

export const authApiEndpoints: readonly Endpoint[] = [
  oidcStartEndpoint,
  oidcCallbackEndpoint,
  createConsentsEndpoint,
  getSessionEndpoint,
  logoutEndpoint,
  listDevAccountsEndpoint,
  devLoginEndpoint,
];
