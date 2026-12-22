import { getAdminN11StatsHandler } from "@/lib/admin/n11-statistics/handlers";
import { adminN11StatsEndpoint } from "@/lib/admin/n11-statistics/endpoints";
import { apiRoute } from "@/lib/api/route";

export const GET = apiRoute(adminN11StatsEndpoint, getAdminN11StatsHandler);
