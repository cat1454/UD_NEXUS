import { apiRoute } from "@/lib/api/route";
import { moderationDeps } from "@/lib/moderation/deps";
import { resolveModerationReportEndpoint } from "@/lib/moderation/endpoints";
import { createResolveModerationReportHandler } from "@/lib/moderation/handlers";

export const POST = apiRoute(
  resolveModerationReportEndpoint,
  createResolveModerationReportHandler(moderationDeps),
);
