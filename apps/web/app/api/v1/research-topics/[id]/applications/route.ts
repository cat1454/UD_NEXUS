import { defaultResearchDeps } from "@/lib/research/deps";
import { applyToTopicRoute, listTopicApplicationsRoute } from "@/lib/research/topics";

export const GET = listTopicApplicationsRoute(defaultResearchDeps);
export const POST = applyToTopicRoute(defaultResearchDeps);
