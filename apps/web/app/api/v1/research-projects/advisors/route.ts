import { defaultResearchDeps } from "@/lib/research/deps";
import { listResearchAdvisorsRoute } from "@/lib/research/lookups";

export const GET = listResearchAdvisorsRoute(defaultResearchDeps);
