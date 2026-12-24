import { apiRoute } from "@/lib/api/route";
import { defaultMeDeps } from "@/lib/me/deps";
import { createStaffRoleRequestEndpoint } from "@/lib/me/staff-role-endpoints";
import { createStaffRoleRequestHandler } from "@/lib/me/staff-role-handlers";

// API-205 (ADR-57)
export const POST = apiRoute(
  createStaffRoleRequestEndpoint,
  createStaffRoleRequestHandler(defaultMeDeps),
);
