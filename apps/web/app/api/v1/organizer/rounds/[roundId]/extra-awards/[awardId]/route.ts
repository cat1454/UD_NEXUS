import { apiRoute } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { deleteExtraAwardEndpoint } from "@/lib/results/extra-award-endpoints";
import { createDeleteExtraAwardHandler } from "@/lib/results/extra-award-handlers";

export const DELETE = apiRoute(
  deleteExtraAwardEndpoint,
  createDeleteExtraAwardHandler({ prisma: getPrisma, now: () => new Date() }),
);
