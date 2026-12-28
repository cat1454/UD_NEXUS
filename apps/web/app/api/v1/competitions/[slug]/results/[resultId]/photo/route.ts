import { apiRoute } from "@/lib/api/route";
import { defaultResultPhotoDeps } from "@/lib/results/photo-deps";
import { getResultPhotoEndpoint } from "@/lib/results/photo-endpoints";
import { createGetResultPhotoHandler } from "@/lib/results/photo-handlers";

export const runtime = "nodejs";

export const GET = apiRoute(
  getResultPhotoEndpoint,
  createGetResultPhotoHandler(defaultResultPhotoDeps),
);
