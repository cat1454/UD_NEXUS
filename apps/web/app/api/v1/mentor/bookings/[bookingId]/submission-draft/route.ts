import { apiRoute } from "@/lib/api/route";
import { getMentorBookingSubmissionDraftEndpoint } from "@/lib/mentoring/mentor-endpoints";
import {
  createGetMentorBookingSubmissionDraftHandler,
  mentoringHandlersDeps,
} from "@/lib/mentoring/mentor-handlers";

export const GET = apiRoute(
  getMentorBookingSubmissionDraftEndpoint,
  createGetMentorBookingSubmissionDraftHandler(mentoringHandlersDeps),
);
