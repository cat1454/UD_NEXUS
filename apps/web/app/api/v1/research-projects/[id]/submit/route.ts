import { defaultResearchDeps } from "@/lib/research/deps";
import { submitResearchProjectRoute } from "@/lib/research/workflow";

export const POST = submitResearchProjectRoute(defaultResearchDeps);
