import { defaultAdminAuditLogDeps } from "@/lib/admin/audit-logs/deps";
import { listAdminAuditLogsEndpoint } from "@/lib/admin/audit-logs/endpoints";
import { createListAdminAuditLogsHandler } from "@/lib/admin/audit-logs/handlers";
import { apiRoute } from "@/lib/api/route";

// API-127 (T-028)
export const GET = apiRoute(
  listAdminAuditLogsEndpoint,
  createListAdminAuditLogsHandler(defaultAdminAuditLogDeps),
);
