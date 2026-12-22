import type { Endpoint } from "@/lib/api/endpoint";

import {
  createAliasBlockEndpoint,
  deleteAliasBlockEndpoint,
  listAliasBlocksEndpoint,
} from "./endpoints";

export const aliasBlocksApiEndpoints: readonly Endpoint[] = [
  createAliasBlockEndpoint,
  deleteAliasBlockEndpoint,
  listAliasBlocksEndpoint,
];
