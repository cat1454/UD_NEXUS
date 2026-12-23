import { apiRoute } from "@/lib/api/route";
import { withdrawConsentEndpoint } from "@/lib/consents/endpoints";
import { createWithdrawConsentHandler } from "@/lib/consents/handlers";

export const DELETE = apiRoute(withdrawConsentEndpoint, createWithdrawConsentHandler());
