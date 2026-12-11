import { apiRoute } from "@/lib/api/route";
import { defaultMeDeps } from "@/lib/me/deps";
import { verifySchoolEmailOtpEndpoint } from "@/lib/me/endpoints";
import { createVerifySchoolEmailOtpHandler } from "@/lib/me/handlers";

// API-134 (T-020)
export const POST = apiRoute(
  verifySchoolEmailOtpEndpoint,
  createVerifySchoolEmailOtpHandler(defaultMeDeps),
);
