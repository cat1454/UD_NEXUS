import type { Endpoint } from "@/lib/api/endpoint";

import {
  listAdminAuditLogsEndpoint,
  verifyAdminAuditLogIntegrityEndpoint,
} from "./audit-logs/endpoints";
import {
  createAdminEmailDomainEndpoint,
  listAdminEmailDomainsEndpoint,
  updateAdminEmailDomainEndpoint,
} from "./email-domains/endpoints";
import { adminN11StatsEndpoint, exportAdminN11StatsEndpoint } from "./n11-statistics/endpoints";
import {
  listAdminOrganizerUnitsEndpoint,
  attachParentUnitEndpoint,
  grantOrganizerUnitEndpoint,
  inviteUnitLeadEndpoint,
  suspendOrganizerUnitEndpoint,
} from "./organizer-units/endpoints";
import {
  decideStaffRoleRequestEndpoint,
  listStaffRoleRequestsEndpoint,
} from "./staff-role-requests/endpoints";
import { listSystemRolesEndpoint, updateSystemRoleEndpoint } from "./system-roles/endpoints";
import { listAdminUsersVerificationEndpoint, verifyAdminUserEndpoint } from "./users/endpoints";

export const adminApiEndpoints: readonly Endpoint[] = [
  listAdminAuditLogsEndpoint,
  verifyAdminAuditLogIntegrityEndpoint,
  listAdminEmailDomainsEndpoint,
  createAdminEmailDomainEndpoint,
  updateAdminEmailDomainEndpoint,
  adminN11StatsEndpoint,
  exportAdminN11StatsEndpoint,
  listAdminOrganizerUnitsEndpoint,
  grantOrganizerUnitEndpoint,
  inviteUnitLeadEndpoint,
  suspendOrganizerUnitEndpoint,
  attachParentUnitEndpoint,
  listAdminUsersVerificationEndpoint,
  verifyAdminUserEndpoint,
  listSystemRolesEndpoint,
  updateSystemRoleEndpoint,
  listStaffRoleRequestsEndpoint,
  decideStaffRoleRequestEndpoint,
];
