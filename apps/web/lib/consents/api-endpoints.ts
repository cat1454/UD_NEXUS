import type { Endpoint } from "@/lib/api/endpoint";

import { listMyConsentsEndpoint, withdrawConsentEndpoint } from "./endpoints";

export const consentsApiEndpoints: readonly Endpoint[] = [
  listMyConsentsEndpoint,
  withdrawConsentEndpoint,
];
