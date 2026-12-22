import type { Endpoint } from "@/lib/api/endpoint";

import {
  decideModerationAppealEndpoint,
  listModerationAppealsEndpoint,
  listModerationReportsEndpoint,
  resolveModerationReportEndpoint,
} from "./endpoints";
import { revealModerationIdentityEndpoint } from "./identity-reveal-endpoint";

export const moderationApiEndpoints: readonly Endpoint[] = [
  listModerationReportsEndpoint,
  resolveModerationReportEndpoint,
  listModerationAppealsEndpoint,
  decideModerationAppealEndpoint,
  revealModerationIdentityEndpoint,
];
