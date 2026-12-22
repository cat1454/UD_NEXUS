import { apiRoute } from "@/lib/api/route";
import { defaultTeamsDeps } from "@/lib/teams/deps";
import { closeTeamRecruitmentEndpoint } from "@/lib/teams/recruitment-endpoints";
import { createCloseTeamRecruitmentHandler } from "@/lib/teams/recruitment-handlers";

// API-187 (T-423)
export const POST = apiRoute(
  closeTeamRecruitmentEndpoint,
  createCloseTeamRecruitmentHandler(defaultTeamsDeps),
);
