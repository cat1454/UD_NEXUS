import type { Endpoint } from "@/lib/api/endpoint";

import { exportCompetitionReportEndpoint } from "./report-endpoints";

export const exportsApiEndpoints: readonly Endpoint[] = [exportCompetitionReportEndpoint];
