import { apiRoute } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { updateOrganizerRoundStatusEndpoint } from "@/lib/organizer/rounds/endpoints";
import { createUpdateOrganizerRoundStatusHandler } from "@/lib/organizer/rounds/handlers";

export const PATCH = apiRoute(
  updateOrganizerRoundStatusEndpoint,
  createUpdateOrganizerRoundStatusHandler({ prisma: getPrisma, now: () => new Date() }),
);
