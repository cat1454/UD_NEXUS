import { listStaffRoleRequestsEndpoint } from "@/lib/admin/staff-role-requests/endpoints";
import { createListStaffRoleRequestsHandler } from "@/lib/admin/staff-role-requests/handlers";
import { defaultSystemRoleDeps } from "@/lib/admin/system-roles/handlers";
import { apiRoute } from "@/lib/api/route";

export const GET = apiRoute(
  listStaffRoleRequestsEndpoint,
  createListStaffRoleRequestsHandler(defaultSystemRoleDeps),
);
