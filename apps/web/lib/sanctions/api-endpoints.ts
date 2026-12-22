import type { Endpoint } from "@/lib/api/endpoint";

import { createAppealEndpoint, listMySanctionsEndpoint } from "./endpoints";

export const sanctionsApiEndpoints: readonly Endpoint[] = [
  createAppealEndpoint,
  listMySanctionsEndpoint,
];
