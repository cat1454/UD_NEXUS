import { defaultResearchDeps } from "@/lib/research/deps";
import { updateDraftRoute } from "@/lib/research/handlers";
import { getResearchProjectRoute } from "@/lib/research/read";

export const GET = getResearchProjectRoute(defaultResearchDeps);
export const PATCH = updateDraftRoute(defaultResearchDeps);
