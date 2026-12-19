import { apiRoute } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { deleteOrganizerRoundEndpoint } from "@/lib/organizer/rounds/endpoints";
import { createDeleteOrganizerRoundHandler } from "@/lib/organizer/rounds/handlers";

export const DELETE = apiRoute(
  deleteOrganizerRoundEndpoint,
  createDeleteOrganizerRoundHandler({ prisma: getPrisma, now: () => new Date() }),
);
