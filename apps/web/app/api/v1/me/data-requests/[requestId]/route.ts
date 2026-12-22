import { apiRoute } from "@/lib/api/route";
import { dataRequestDeps } from "@/lib/data-requests/deps";
import { getDataRequestEndpoint } from "@/lib/data-requests/endpoints";
import { createGetDataRequestHandler } from "@/lib/data-requests/handlers";

export const GET = apiRoute(getDataRequestEndpoint, createGetDataRequestHandler(dataRequestDeps));
