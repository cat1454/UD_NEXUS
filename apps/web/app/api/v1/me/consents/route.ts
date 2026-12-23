import { apiRoute } from "@/lib/api/route";
import { listMyConsentsEndpoint } from "@/lib/consents/endpoints";
import { createListMyConsentsHandler } from "@/lib/consents/handlers";

export const GET = apiRoute(listMyConsentsEndpoint, createListMyConsentsHandler());
