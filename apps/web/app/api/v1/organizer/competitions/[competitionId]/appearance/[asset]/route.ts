import { apiRoute } from "@/lib/api/route";
import { deleteS3Object, putS3Object } from "@/lib/competitions/storage";
import { getPrisma } from "@/lib/db";
import {
  deleteCompetitionAppearanceAssetEndpoint,
  uploadCompetitionAppearanceAssetEndpoint,
} from "@/lib/organizer/competitions/appearance-endpoints";
import {
  createDeleteCompetitionAppearanceAssetHandler,
  createUploadCompetitionAppearanceAssetHandler,
} from "@/lib/organizer/competitions/appearance-handlers";

export const runtime = "nodejs";

const deps = {
  prisma: getPrisma,
  now: () => new Date(),
  putObject: putS3Object,
  deleteObject: deleteS3Object,
};

export const PUT = apiRoute(
  uploadCompetitionAppearanceAssetEndpoint,
  createUploadCompetitionAppearanceAssetHandler(deps),
);

export const DELETE = apiRoute(
  deleteCompetitionAppearanceAssetEndpoint,
  createDeleteCompetitionAppearanceAssetHandler(deps),
);
