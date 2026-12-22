import { apiRoute } from "@/lib/api/route";
import { listMentorBookingsEndpoint } from "@/lib/mentoring/mentor-endpoints";
import {
  createListMentorBookingsHandler,
  mentoringHandlersDeps,
} from "@/lib/mentoring/mentor-handlers";

export const GET = apiRoute(
  listMentorBookingsEndpoint,
  createListMentorBookingsHandler(mentoringHandlersDeps),
);
