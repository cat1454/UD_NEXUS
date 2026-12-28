import { apiRoute } from "@/lib/api/route";
import { defaultResultPhotoDeps, resultPhotoPreflight } from "@/lib/results/photo-deps";
import {
  deleteResultPhotoEndpoint,
  uploadResultPhotoEndpoint,
} from "@/lib/results/photo-endpoints";
import {
  createDeleteResultPhotoHandler,
  createUploadResultPhotoHandler,
} from "@/lib/results/photo-handlers";

export const runtime = "nodejs";

export const PUT = apiRoute(
  uploadResultPhotoEndpoint,
  createUploadResultPhotoHandler(defaultResultPhotoDeps),
  { beforeBody: resultPhotoPreflight },
);
export const DELETE = apiRoute(
  deleteResultPhotoEndpoint,
  createDeleteResultPhotoHandler(defaultResultPhotoDeps),
);
