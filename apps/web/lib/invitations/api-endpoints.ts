import type { Endpoint } from "@/lib/api/endpoint";

import { createOrganizerInvitationEndpoint } from "./create-contract";
import { createJudgeInvitationsEndpoint } from "./create-judge-contract";
import { createMentorInvitationsEndpoint } from "./create-mentor-contract";
import {
  acceptOrganizerInvitationEndpoint,
  acceptReceivedInvitationEndpoint,
  previewOrganizerInvitationEndpoint,
} from "./endpoints";

export const invitationsApiEndpoints: readonly Endpoint[] = [
  createOrganizerInvitationEndpoint,
  createJudgeInvitationsEndpoint,
  createMentorInvitationsEndpoint,
  acceptOrganizerInvitationEndpoint,
  acceptReceivedInvitationEndpoint,
  previewOrganizerInvitationEndpoint,
];
