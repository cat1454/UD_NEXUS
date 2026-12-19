import { apiRoute } from "@/lib/api/route";
import { sanctionDeps } from "@/lib/sanctions/deps";
import { createAppealEndpoint } from "@/lib/sanctions/endpoints";
import { createAppealHandler } from "@/lib/sanctions/handlers";

export const POST = apiRoute(createAppealEndpoint, createAppealHandler(sanctionDeps));
