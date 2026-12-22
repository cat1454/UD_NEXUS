import type { Endpoint } from "@/lib/api/endpoint";

import { configureRoundMentoringEndpoint, listCompetitionMentorsEndpoint } from "./endpoints";
import {
  createMentorFeedbackEndpoint,
  createMentorSlotEndpoint,
  deleteMentorSlotEndpoint,
  getMentorBookingSubmissionDraftEndpoint,
  listMentorBookingsEndpoint,
  listMentorSlotsEndpoint,
  updateMentorSlotEndpoint,
} from "./mentor-endpoints";

export const mentoringApiEndpoints: readonly Endpoint[] = [
  configureRoundMentoringEndpoint,
  listCompetitionMentorsEndpoint,
  listMentorSlotsEndpoint,
  createMentorSlotEndpoint,
  updateMentorSlotEndpoint,
  deleteMentorSlotEndpoint,
  listMentorBookingsEndpoint,
  getMentorBookingSubmissionDraftEndpoint,
  createMentorFeedbackEndpoint,
];
