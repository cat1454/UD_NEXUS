import { apiRoute } from "@/lib/api/route";
import { defaultSubmitDeps } from "@/lib/submissions/deps";
import { fixSubmissionLinkEndpoint } from "@/lib/submissions/endpoints";
import { createFixSubmissionLinkHandler } from "@/lib/submissions/link-fix";

export const PUT = apiRoute(
  fixSubmissionLinkEndpoint,
  createFixSubmissionLinkHandler(defaultSubmitDeps),
);
