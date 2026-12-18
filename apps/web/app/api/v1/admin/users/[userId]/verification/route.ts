import { defaultAdminUserDeps } from "@/lib/admin/users/deps";
import { verifyAdminUserEndpoint } from "@/lib/admin/users/endpoints";
import { createVerifyAdminUserHandler } from "@/lib/admin/users/handlers";
import { apiRoute } from "@/lib/api/route";

export const PATCH = apiRoute(
  verifyAdminUserEndpoint,
  createVerifyAdminUserHandler(defaultAdminUserDeps),
);
