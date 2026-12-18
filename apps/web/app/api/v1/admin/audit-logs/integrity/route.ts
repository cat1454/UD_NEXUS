import { defaultAdminAuditLogDeps } from "@/lib/admin/audit-logs/deps";
import { verifyAdminAuditLogIntegrityEndpoint } from "@/lib/admin/audit-logs/endpoints";
import { createVerifyAdminAuditLogIntegrityHandler } from "@/lib/admin/audit-logs/handlers";
import { apiRoute } from "@/lib/api/route";

// API-128 (T-028)
export const GET = apiRoute(
  verifyAdminAuditLogIntegrityEndpoint,
  createVerifyAdminAuditLogIntegrityHandler(defaultAdminAuditLogDeps),
);
