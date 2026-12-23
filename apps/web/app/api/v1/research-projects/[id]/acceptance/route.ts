import { defaultResearchDeps } from "@/lib/research/deps";
import { recordAcceptanceRoute } from "@/lib/research/report";

export const POST = recordAcceptanceRoute(defaultResearchDeps);
