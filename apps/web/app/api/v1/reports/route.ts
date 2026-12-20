import { apiRoute } from "@/lib/api/route";
import { createReportEndpoint } from "@/lib/reports/endpoint";
import { reportDeps } from "@/lib/reports/deps";
import { createReportHandler } from "@/lib/reports/handlers";

export const POST = apiRoute(createReportEndpoint, createReportHandler(reportDeps));
