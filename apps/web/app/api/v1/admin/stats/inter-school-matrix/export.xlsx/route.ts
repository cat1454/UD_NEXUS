import { exportAdminN11StatsEndpoint } from "@/lib/admin/n11-statistics/endpoints";
import { exportAdminN11StatsHandler } from "@/lib/admin/n11-statistics/handlers";
import { apiRoute } from "@/lib/api/route";

export const GET = apiRoute(exportAdminN11StatsEndpoint, exportAdminN11StatsHandler);
