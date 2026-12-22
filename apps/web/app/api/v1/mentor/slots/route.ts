import { apiRoute } from "@/lib/api/route";
import {
  createMentorSlotEndpoint,
  listMentorSlotsEndpoint,
} from "@/lib/mentoring/mentor-endpoints";
import {
  createCreateMentorSlotHandler,
  createListMentorSlotsHandler,
  mentoringHandlersDeps,
} from "@/lib/mentoring/mentor-handlers";

export const GET = apiRoute(
  listMentorSlotsEndpoint,
  createListMentorSlotsHandler(mentoringHandlersDeps),
);

export const POST = apiRoute(
  createMentorSlotEndpoint,
  createCreateMentorSlotHandler(mentoringHandlersDeps),
);
