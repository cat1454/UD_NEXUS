import type { Endpoint } from "@/lib/api/endpoint";

import { publicLandingEndpoints } from "./endpoints";

export const publicLandingApiEndpoints: readonly Endpoint[] = [...publicLandingEndpoints];
