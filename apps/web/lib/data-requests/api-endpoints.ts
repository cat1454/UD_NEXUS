import type { Endpoint } from "@/lib/api/endpoint";

import {
  createDataRequestEndpoint,
  getDataRequestEndpoint,
  listDataRequestsEndpoint,
} from "./endpoints";

export const dataRequestsApiEndpoints: readonly Endpoint[] = [
  createDataRequestEndpoint,
  getDataRequestEndpoint,
  listDataRequestsEndpoint,
];
