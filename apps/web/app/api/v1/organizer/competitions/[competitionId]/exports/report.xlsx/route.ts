import { apiRoute } from "@/lib/api/route";
import { createExportCompetitionReportHandler } from "@/lib/exports/report-handlers";
import { exportCompetitionReportEndpoint } from "@/lib/exports/report-endpoints";

export const GET = apiRoute(
  exportCompetitionReportEndpoint,
  createExportCompetitionReportHandler(),
);
