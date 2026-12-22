import { apiRoute } from "@/lib/api/route";
import { createMentorFeedbackEndpoint } from "@/lib/mentoring/mentor-endpoints";
import {
  createCreateMentorFeedbackHandler,
  mentoringHandlersDeps,
} from "@/lib/mentoring/mentor-handlers";

export const POST = apiRoute(
  createMentorFeedbackEndpoint,
  createCreateMentorFeedbackHandler(mentoringHandlersDeps),
);
