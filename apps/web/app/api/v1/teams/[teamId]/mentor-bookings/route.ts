import { apiRoute } from "@/lib/api/route";
import { mentoringHandlersDeps } from "@/lib/mentoring/handlers";
import {
  createTeamMentorBookingEndpoint,
  listTeamMentorBookingsEndpoint,
} from "@/lib/mentoring/team-endpoints";
import {
  createCreateTeamMentorBookingHandler,
  createListTeamMentorBookingsHandler,
} from "@/lib/mentoring/team-handlers";

// API-160 (T-094)
export const GET = apiRoute(
  listTeamMentorBookingsEndpoint,
  createListTeamMentorBookingsHandler(mentoringHandlersDeps),
);

// API-43 (T-094)
export const POST = apiRoute(
  createTeamMentorBookingEndpoint,
  createCreateTeamMentorBookingHandler(mentoringHandlersDeps),
);
