import { listModerationReportsEndpoint } from "@/lib/moderation/endpoints";
import { moderationDeps } from "@/lib/moderation/deps";
import { createListModerationReportsHandler } from "@/lib/moderation/handlers";
import { apiRoute } from "@/lib/api/route";

export const GET = apiRoute(
  listModerationReportsEndpoint,
  createListModerationReportsHandler(moderationDeps),
);
