import { defaultResearchDeps } from "@/lib/research/deps";
import { listResearchUnitsRoute } from "@/lib/research/lookups";

export const GET = listResearchUnitsRoute(defaultResearchDeps);
