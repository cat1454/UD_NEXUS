import { apiRoute } from "@/lib/api/route";
import { defaultMeDeps } from "@/lib/me/deps";
import { requestSchoolEmailOtpEndpoint } from "@/lib/me/endpoints";
import { createRequestSchoolEmailOtpHandler } from "@/lib/me/handlers";

// API-133 (T-020)
export const POST = apiRoute(
  requestSchoolEmailOtpEndpoint,
  createRequestSchoolEmailOtpHandler(defaultMeDeps),
);
