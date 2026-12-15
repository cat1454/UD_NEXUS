import { getPrisma } from "@/lib/db";
import { trialRoute } from "@/lib/drop/trial";
export const POST = trialRoute(getPrisma);
