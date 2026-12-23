import { defaultResearchReportDeps } from "@/lib/research/deps";
import { downloadReportRoute } from "@/lib/research/read";
import { submitReportRoute } from "@/lib/research/report";

export const GET = downloadReportRoute(defaultResearchReportDeps);
export const POST = submitReportRoute(defaultResearchReportDeps);
