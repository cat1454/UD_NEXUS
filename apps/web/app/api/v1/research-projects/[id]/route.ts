import { authorizedApiRoute } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { updateResearchProjectEndpoint } from "@/lib/research/endpoints";
import { authorizeUpdate } from "@/lib/research/handlers";

export const PATCH = authorizedApiRoute(updateResearchProjectEndpoint, (request, readParams) =>
  authorizeUpdate(getPrisma(), request, readParams),
);
