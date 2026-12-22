import { apiRoute } from "@/lib/api/route";
import { moderationDeps } from "@/lib/moderation/deps";
import { listModerationAppealsEndpoint } from "@/lib/moderation/endpoints";
import { createListModerationAppealsHandler } from "@/lib/moderation/handlers";

export const GET = apiRoute(
  listModerationAppealsEndpoint,
  createListModerationAppealsHandler(moderationDeps),
);
