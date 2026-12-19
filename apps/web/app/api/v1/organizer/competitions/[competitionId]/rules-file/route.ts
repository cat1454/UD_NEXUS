import { apiRoute } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { deleteS3Object, putS3PdfObject } from "@/lib/competitions/storage";
import { uploadOrganizerCompetitionRulesFileEndpoint } from "@/lib/organizer/competitions/endpoints";
import { createUploadOrganizerCompetitionRulesFileHandler } from "@/lib/organizer/competitions/rules-file-handlers";
import { scanRulesPdf } from "@/lib/organizer/competitions/rules-file-scanner";

export const runtime = "nodejs";

const deps = {
  prisma: getPrisma,
  now: () => new Date(),
  putObject: putS3PdfObject,
  deleteObject: deleteS3Object,
  scanPdf: scanRulesPdf,
};

export const PUT = apiRoute(
  uploadOrganizerCompetitionRulesFileEndpoint,
  createUploadOrganizerCompetitionRulesFileHandler(deps),
);
