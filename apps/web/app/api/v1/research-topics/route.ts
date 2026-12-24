import { defaultResearchDeps } from "@/lib/research/deps";
import { createResearchTopicRoute, listResearchTopicsRoute } from "@/lib/research/topics";

export const GET = listResearchTopicsRoute(defaultResearchDeps);
export const POST = createResearchTopicRoute(defaultResearchDeps);
