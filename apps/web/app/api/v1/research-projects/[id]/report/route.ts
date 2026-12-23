import { defaultResearchReportDeps } from "@/lib/research/deps";
import { submitReportRoute } from "@/lib/research/report";

export const POST = submitReportRoute(defaultResearchReportDeps);
