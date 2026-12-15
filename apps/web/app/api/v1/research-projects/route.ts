import { authorizedApiRoute } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { createResearchProjectEndpoint } from "@/lib/research/endpoints";
import { authorizeCreate } from "@/lib/research/handlers";

export const POST = authorizedApiRoute(createResearchProjectEndpoint, (request) =>
  authorizeCreate(getPrisma(), request),
);
