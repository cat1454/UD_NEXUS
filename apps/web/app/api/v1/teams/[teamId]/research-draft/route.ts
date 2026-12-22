import { defaultResearchDeps } from "@/lib/research/deps";
import { createTeamResearchDraftRoute } from "@/lib/research/team-research-draft";

export const POST = createTeamResearchDraftRoute(defaultResearchDeps);
