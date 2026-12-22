import { apiRoute } from "@/lib/api/route";
import { deleteS3Object, putS3Object } from "@/lib/competitions/storage";
import { getPrisma } from "@/lib/db";
import {
  createDeleteOrganizerCompetitionBannerHandler,
  createUploadOrganizerCompetitionBannerHandler,
} from "@/lib/organizer/competitions/banner-handlers";
import {
  deleteOrganizerCompetitionBannerEndpoint,
  uploadOrganizerCompetitionBannerEndpoint,
} from "@/lib/organizer/competitions/endpoints";

export const runtime = "nodejs";

const deps = {
  prisma: getPrisma,
  now: () => new Date(),
  putObject: putS3Object,
  deleteObject: deleteS3Object,
};

export const PUT = apiRoute(
  uploadOrganizerCompetitionBannerEndpoint,
  createUploadOrganizerCompetitionBannerHandler(deps),
);

export const DELETE = apiRoute(
  deleteOrganizerCompetitionBannerEndpoint,
  createDeleteOrganizerCompetitionBannerHandler(deps),
);
