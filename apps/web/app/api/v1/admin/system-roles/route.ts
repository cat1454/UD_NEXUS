import { listSystemRolesEndpoint } from "@/lib/admin/system-roles/endpoints";
import {
  createListSystemRolesHandler,
  defaultSystemRoleDeps,
} from "@/lib/admin/system-roles/handlers";
import { apiRoute } from "@/lib/api/route";

export const GET = apiRoute(
  listSystemRolesEndpoint,
  createListSystemRolesHandler(defaultSystemRoleDeps),
);
