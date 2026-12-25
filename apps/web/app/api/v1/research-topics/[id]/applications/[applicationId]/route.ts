import { defaultResearchDeps } from "@/lib/research/deps";
import { decideTopicApplicationRoute, withdrawTopicApplicationRoute } from "@/lib/research/topics";

export const PATCH = decideTopicApplicationRoute(defaultResearchDeps);
export const DELETE = withdrawTopicApplicationRoute(defaultResearchDeps);
