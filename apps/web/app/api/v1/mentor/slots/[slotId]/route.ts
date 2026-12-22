import { apiRoute } from "@/lib/api/route";
import {
  deleteMentorSlotEndpoint,
  updateMentorSlotEndpoint,
} from "@/lib/mentoring/mentor-endpoints";
import {
  createDeleteMentorSlotHandler,
  createUpdateMentorSlotHandler,
  mentoringHandlersDeps,
} from "@/lib/mentoring/mentor-handlers";

export const PATCH = apiRoute(
  updateMentorSlotEndpoint,
  createUpdateMentorSlotHandler(mentoringHandlersDeps),
);

export const DELETE = apiRoute(
  deleteMentorSlotEndpoint,
  createDeleteMentorSlotHandler(mentoringHandlersDeps),
);
