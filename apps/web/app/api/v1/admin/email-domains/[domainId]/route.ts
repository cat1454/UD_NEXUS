import { defaultAdminEmailDomainDeps } from "@/lib/admin/email-domains/deps";
import { updateAdminEmailDomainEndpoint } from "@/lib/admin/email-domains/endpoints";
import { createUpdateAdminEmailDomainHandler } from "@/lib/admin/email-domains/handlers";
import { apiRoute } from "@/lib/api/route";

// API-122 (T-027)
export const PATCH = apiRoute(
  updateAdminEmailDomainEndpoint,
  createUpdateAdminEmailDomainHandler(defaultAdminEmailDomainDeps),
);
