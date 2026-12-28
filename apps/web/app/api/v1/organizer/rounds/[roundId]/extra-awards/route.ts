import { apiRoute } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import {
  createExtraAwardEndpoint,
  listExtraAwardsEndpoint,
} from "@/lib/results/extra-award-endpoints";
import {
  createCreateExtraAwardHandler,
  createListExtraAwardsHandler,
} from "@/lib/results/extra-award-handlers";

const deps = { prisma: getPrisma, now: () => new Date() };

export const GET = apiRoute(listExtraAwardsEndpoint, createListExtraAwardsHandler(deps));
export const POST = apiRoute(createExtraAwardEndpoint, createCreateExtraAwardHandler(deps));
