import { apiRoute } from "@/lib/api/route";
import { defaultMeDeps } from "@/lib/me/deps";
import { updateStudentIdentityEndpoint } from "@/lib/me/endpoints";
import { createUpdateStudentIdentityHandler } from "@/lib/me/handlers";

// API-08 (T-020)
export const PUT = apiRoute(
  updateStudentIdentityEndpoint,
  createUpdateStudentIdentityHandler(defaultMeDeps),
);
