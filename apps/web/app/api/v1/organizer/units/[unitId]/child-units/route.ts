import { apiRoute } from "@/lib/api/route";
import { listChildUnitsEndpoint } from "@/lib/organizer/child-units/endpoints";
import { createListChildUnitsHandler } from "@/lib/organizer/child-units/handlers";

export const GET = apiRoute(listChildUnitsEndpoint, createListChildUnitsHandler());
