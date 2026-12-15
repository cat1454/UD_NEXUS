import { apiRoute } from "@/lib/api/route";
import { defaultDropChoiceDeps } from "@/lib/drop/choice-deps";
import { submitDropChoiceEndpoint } from "@/lib/drop/choice-endpoints";
import { createSubmitDropChoiceHandler } from "@/lib/drop/choice-handlers";

// API-51 (T-098)
export const PUT = apiRoute(
  submitDropChoiceEndpoint,
  createSubmitDropChoiceHandler(defaultDropChoiceDeps),
);
