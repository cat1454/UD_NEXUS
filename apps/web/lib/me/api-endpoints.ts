import type { Endpoint } from "@/lib/api/endpoint";

import {
  listUniversitiesEndpoint,
  requestSchoolEmailOtpEndpoint,
  updateStudentIdentityEndpoint,
  verifySchoolEmailOtpEndpoint,
} from "./endpoints";
import { meProfileEndpoints } from "./profile-endpoints";

export const meApiEndpoints: readonly Endpoint[] = [
  listUniversitiesEndpoint,
  updateStudentIdentityEndpoint,
  requestSchoolEmailOtpEndpoint,
  verifySchoolEmailOtpEndpoint,
  ...meProfileEndpoints,
];
