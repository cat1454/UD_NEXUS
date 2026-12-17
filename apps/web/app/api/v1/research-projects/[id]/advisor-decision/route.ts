import { defaultResearchDeps } from "@/lib/research/deps";
import { advisorDecisionRoute } from "@/lib/research/workflow";

export const POST = advisorDecisionRoute(defaultResearchDeps);
