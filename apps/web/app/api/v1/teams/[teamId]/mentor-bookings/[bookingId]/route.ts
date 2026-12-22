import { apiRoute } from "@/lib/api/route";
import { mentoringHandlersDeps } from "@/lib/mentoring/handlers";
import { cancelTeamMentorBookingEndpoint } from "@/lib/mentoring/team-endpoints";
import { createCancelTeamMentorBookingHandler } from "@/lib/mentoring/team-handlers";

// API-43 (T-094)
export const DELETE = apiRoute(
  cancelTeamMentorBookingEndpoint,
  createCancelTeamMentorBookingHandler(mentoringHandlersDeps),
);
