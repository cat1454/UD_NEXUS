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
import {
  cancelTeamMentorBookingEndpoint,
  createTeamMentorBookingEndpoint,
  listAvailableMentorSlotsEndpoint,
  listTeamMentorBookingsEndpoint,
  listTeamMentorFeedbacksEndpoint,
} from "./team-endpoints";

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
  listAvailableMentorSlotsEndpoint,
  createTeamMentorBookingEndpoint,
  cancelTeamMentorBookingEndpoint,
  listTeamMentorBookingsEndpoint,
  listTeamMentorFeedbacksEndpoint,
];
