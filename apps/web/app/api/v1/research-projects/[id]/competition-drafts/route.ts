import { createCompetitionDraftRoute } from "@/lib/research/competition-drafts";
import { defaultResearchDeps } from "@/lib/research/deps";

export const POST = createCompetitionDraftRoute(defaultResearchDeps);
