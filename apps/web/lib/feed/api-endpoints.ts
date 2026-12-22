import type { Endpoint } from "@/lib/api/endpoint";

import { connectionEndpoints } from "./connections-endpoints";
import { feedEndpoints } from "./endpoints";

export const feedApiEndpoints: readonly Endpoint[] = [...connectionEndpoints, ...feedEndpoints];
