import { defaultResearchDeps } from "@/lib/research/deps";
import { createDraftRoute } from "@/lib/research/handlers";
import { listResearchProjectsRoute } from "@/lib/research/read";

export const GET = listResearchProjectsRoute(defaultResearchDeps);
export const POST = createDraftRoute(defaultResearchDeps);
