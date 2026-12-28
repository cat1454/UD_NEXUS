import { apiRoute } from "@/lib/api/route";
import { defaultResultPhotoDeps } from "@/lib/results/photo-deps";
import { listResultPhotosEndpoint } from "@/lib/results/photo-endpoints";
import { createListResultPhotosHandler } from "@/lib/results/photo-handlers";

export const GET = apiRoute(
  listResultPhotosEndpoint,
  createListResultPhotosHandler(defaultResultPhotoDeps),
);
