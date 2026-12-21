import { getPrisma } from "@/lib/db";
import { submissionDeadlineRoutes } from "@/lib/submissions/deadline-handlers";

// API-174 (T-368)
export const GET = submissionDeadlineRoutes(getPrisma);
