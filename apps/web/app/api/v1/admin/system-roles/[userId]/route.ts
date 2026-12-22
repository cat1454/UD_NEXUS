import { updateSystemRoleEndpoint } from "@/lib/admin/system-roles/endpoints";
import {
  createUpdateSystemRoleHandler,
  defaultSystemRoleDeps,
} from "@/lib/admin/system-roles/handlers";
import { apiRoute } from "@/lib/api/route";

export const PATCH = apiRoute(
  updateSystemRoleEndpoint,
  createUpdateSystemRoleHandler(defaultSystemRoleDeps),
);
