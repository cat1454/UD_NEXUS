import { getPrisma } from "@/lib/db";
import { extendRoundDeadlineRoute } from "@/lib/rounds/extension";
export const POST = extendRoundDeadlineRoute(getPrisma);
