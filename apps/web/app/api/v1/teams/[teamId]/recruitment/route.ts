import { apiRoute } from "@/lib/api/route";
import { defaultTeamsDeps } from "@/lib/teams/deps";
import {
  createTeamRecruitmentEndpoint,
  getTeamRecruitmentEndpoint,
  updateTeamRecruitmentEndpoint,
} from "@/lib/teams/recruitment-endpoints";
import {
  createCreateTeamRecruitmentHandler,
  createGetTeamRecruitmentHandler,
  createUpdateTeamRecruitmentHandler,
} from "@/lib/teams/recruitment-handlers";

// API-184, API-185, API-186 (T-423)
export const GET = apiRoute(
  getTeamRecruitmentEndpoint,
  createGetTeamRecruitmentHandler(defaultTeamsDeps),
);
export const POST = apiRoute(
  createTeamRecruitmentEndpoint,
  createCreateTeamRecruitmentHandler(defaultTeamsDeps),
);
export const PATCH = apiRoute(
  updateTeamRecruitmentEndpoint,
  createUpdateTeamRecruitmentHandler(defaultTeamsDeps),
);
