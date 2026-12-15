import { apiRoute } from "@/lib/api/route";
import { defaultDropRoomDeps } from "@/lib/drop/room-deps";
import { getDropRoomEndpoint } from "@/lib/drop/room-endpoints";
import { createGetDropRoomHandler } from "@/lib/drop/room-handlers";

// API-50 (T-070)
export const GET = apiRoute(getDropRoomEndpoint, createGetDropRoomHandler(defaultDropRoomDeps));
