import { apiRoute } from "@/lib/api/route";
import { dataRequestDeps } from "@/lib/data-requests/deps";
import { createDataRequestEndpoint, listDataRequestsEndpoint } from "@/lib/data-requests/endpoints";
import {
  createDataRequestHandler,
  createListDataRequestsHandler,
} from "@/lib/data-requests/handlers";

export const GET = apiRoute(
  listDataRequestsEndpoint,
  createListDataRequestsHandler(dataRequestDeps),
);
export const POST = apiRoute(createDataRequestEndpoint, createDataRequestHandler(dataRequestDeps));
