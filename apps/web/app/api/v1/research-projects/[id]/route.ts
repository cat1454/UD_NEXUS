import { defaultResearchDeps } from "@/lib/research/deps";
import { updateDraftRoute } from "@/lib/research/handlers";

export const PATCH = updateDraftRoute(defaultResearchDeps);
