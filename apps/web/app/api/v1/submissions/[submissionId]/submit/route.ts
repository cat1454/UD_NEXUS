import { apiRoute } from "@/lib/api/route";
import { defaultSubmitDeps } from "@/lib/submissions/deps";
import { submitSubmissionEndpoint } from "@/lib/submissions/endpoints";
import { createSubmitSubmissionHandler } from "@/lib/submissions/submit-handlers";

export const POST = apiRoute(
  submitSubmissionEndpoint,
  createSubmitSubmissionHandler(defaultSubmitDeps),
);
