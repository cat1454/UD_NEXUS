import type { Endpoint } from "@/lib/api/endpoint";

import { extendRoundDeadlineEndpoint } from "./extension-endpoint";

export const roundsApiEndpoints: readonly Endpoint[] = [extendRoundDeadlineEndpoint];
