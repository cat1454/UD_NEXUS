import { apiRoute } from "@/lib/api/route";
import { defaultTeamsDeps } from "@/lib/teams/deps";
import { listTeamRecruitmentsEndpoint } from "@/lib/teams/recruitment-endpoints";
import { createListTeamRecruitmentsHandler } from "@/lib/teams/recruitment-handlers";

// API-183 (T-423)
export const GET = apiRoute(
  listTeamRecruitmentsEndpoint,
  createListTeamRecruitmentsHandler(defaultTeamsDeps),
);
