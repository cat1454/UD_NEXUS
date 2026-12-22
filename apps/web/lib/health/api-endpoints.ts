import type { Endpoint } from "@/lib/api/endpoint";

import { healthLiveEndpoint, healthReadyEndpoint } from "./endpoints";

export const healthApiEndpoints: readonly Endpoint[] = [healthLiveEndpoint, healthReadyEndpoint];
