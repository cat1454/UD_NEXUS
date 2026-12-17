import { apiRoute } from "@/lib/api/route";
import { defaultSubmitDeps } from "@/lib/submissions/deps";
import { preflightSubmissionEndpoint } from "@/lib/submissions/endpoints";
import { createPreflightSubmissionHandler } from "@/lib/submissions/submit-handlers";

export const POST = apiRoute(
  preflightSubmissionEndpoint,
  createPreflightSubmissionHandler(defaultSubmitDeps),
);
