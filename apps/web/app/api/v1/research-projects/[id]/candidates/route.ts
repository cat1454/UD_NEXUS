import { defaultResearchDeps } from "@/lib/research/deps";
import { listResearchCandidatesRoute } from "@/lib/research/invitations";

export const GET = listResearchCandidatesRoute(defaultResearchDeps);
