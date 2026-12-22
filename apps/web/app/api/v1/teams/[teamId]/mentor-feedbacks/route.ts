import { apiRoute } from "@/lib/api/route";
import { mentoringHandlersDeps } from "@/lib/mentoring/handlers";
import { listTeamMentorFeedbacksEndpoint } from "@/lib/mentoring/team-endpoints";
import { createListTeamMentorFeedbacksHandler } from "@/lib/mentoring/team-handlers";

// API-44 (T-094)
export const GET = apiRoute(
  listTeamMentorFeedbacksEndpoint,
  createListTeamMentorFeedbacksHandler(mentoringHandlersDeps),
);
