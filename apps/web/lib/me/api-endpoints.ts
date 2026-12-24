import type { Endpoint } from "@/lib/api/endpoint";

import {
  listUniversitiesEndpoint,
  requestSchoolEmailOtpEndpoint,
  updateStudentIdentityEndpoint,
  verifySchoolEmailOtpEndpoint,
} from "./endpoints";
import { meProfileEndpoints } from "./profile-endpoints";
import { createStaffRoleRequestEndpoint } from "./staff-role-endpoints";

export const meApiEndpoints: readonly Endpoint[] = [
  listUniversitiesEndpoint,
  updateStudentIdentityEndpoint,
  requestSchoolEmailOtpEndpoint,
  verifySchoolEmailOtpEndpoint,
  createStaffRoleRequestEndpoint,
  ...meProfileEndpoints,
];
