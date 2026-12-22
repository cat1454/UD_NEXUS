import { apiRoute } from "@/lib/api/route";
import { moderationDeps } from "@/lib/moderation/deps";
import { decideModerationAppealEndpoint } from "@/lib/moderation/endpoints";
import { createDecideModerationAppealHandler } from "@/lib/moderation/handlers";

export const PATCH = apiRoute(
  decideModerationAppealEndpoint,
  createDecideModerationAppealHandler(moderationDeps),
);
