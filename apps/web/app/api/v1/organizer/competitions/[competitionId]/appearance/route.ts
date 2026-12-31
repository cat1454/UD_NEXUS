import { apiRoute } from "@/lib/api/route";
import { deleteS3Object, putS3Object } from "@/lib/competitions/storage";
import { getPrisma } from "@/lib/db";
import { updateCompetitionAppearanceEndpoint } from "@/lib/organizer/competitions/appearance-endpoints";
import { createUpdateCompetitionAppearanceHandler } from "@/lib/organizer/competitions/appearance-handlers";

export const runtime = "nodejs";

export const PUT = apiRoute(
  updateCompetitionAppearanceEndpoint,
  createUpdateCompetitionAppearanceHandler({
    prisma: getPrisma,
    now: () => new Date(),
    putObject: putS3Object,
    deleteObject: deleteS3Object,
  }),
);
