import { apiRoute } from "@/lib/api/route";
import { sanctionDeps } from "@/lib/sanctions/deps";
import { listMySanctionsEndpoint } from "@/lib/sanctions/endpoints";
import { createListMySanctionsHandler } from "@/lib/sanctions/handlers";

export const GET = apiRoute(listMySanctionsEndpoint, createListMySanctionsHandler(sanctionDeps));
