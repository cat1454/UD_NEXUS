import { defaultAdminEmailDomainDeps } from "@/lib/admin/email-domains/deps";
import {
  createAdminEmailDomainEndpoint,
  listAdminEmailDomainsEndpoint,
} from "@/lib/admin/email-domains/endpoints";
import {
  createCreateAdminEmailDomainHandler,
  createListAdminEmailDomainsHandler,
} from "@/lib/admin/email-domains/handlers";
import { apiRoute } from "@/lib/api/route";

// API-121 (T-027)
export const GET = apiRoute(
  listAdminEmailDomainsEndpoint,
  createListAdminEmailDomainsHandler(defaultAdminEmailDomainDeps),
);

export const POST = apiRoute(
  createAdminEmailDomainEndpoint,
  createCreateAdminEmailDomainHandler(defaultAdminEmailDomainDeps),
);
