import type { Endpoint } from "@/lib/api/endpoint";

import { createReportEndpoint } from "./endpoint";

export const reportsApiEndpoints: readonly Endpoint[] = [createReportEndpoint];
