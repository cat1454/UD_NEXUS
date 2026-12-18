import { defaultAdminUserDeps } from "@/lib/admin/users/deps";
import { listAdminUsersVerificationEndpoint } from "@/lib/admin/users/endpoints";
import { createListAdminUsersVerificationHandler } from "@/lib/admin/users/handlers";
import { apiRoute } from "@/lib/api/route";

export const GET = apiRoute(
  listAdminUsersVerificationEndpoint,
  createListAdminUsersVerificationHandler(defaultAdminUserDeps),
);
