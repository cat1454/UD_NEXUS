import { decideStaffRoleRequestEndpoint } from "@/lib/admin/staff-role-requests/endpoints";
import { createDecideStaffRoleRequestHandler } from "@/lib/admin/staff-role-requests/handlers";
import { defaultSystemRoleDeps } from "@/lib/admin/system-roles/handlers";
import { apiRoute } from "@/lib/api/route";

export const PATCH = apiRoute(
  decideStaffRoleRequestEndpoint,
  createDecideStaffRoleRequestHandler(defaultSystemRoleDeps),
);
