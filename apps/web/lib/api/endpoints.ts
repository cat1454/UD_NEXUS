import { readReviewEndpoint, writeReviewEndpoint } from "@/lib/organizer/review-endpoints";
import { adminN11StatsEndpoint } from "@/lib/admin/n11-statistics/endpoints";
import { organizerCompetitionStatsEndpoint } from "@/lib/organizer/competition-stats/endpoints";
import { connectionEndpoints } from "@/lib/feed/connections-endpoints";
import { publicLandingEndpoints } from "@/lib/public-landing/endpoints";
import { feedEndpoints } from "@/lib/feed/endpoints";
import { listMySubmissionDeadlinesEndpoint } from "@/lib/submissions/deadline-endpoints";
import { researchInvitationEndpoints } from "@/lib/research/invitations-endpoints";
import { z } from "zod";
import {
  createOrganizerUnitEndpoint,
  listOrganizerUnitsEndpoint,
  updateOrganizerUnitEndpoint,
} from "@/lib/organizer/units/endpoints";
import {
  previewOrganizerInvitationEndpoint,
  acceptOrganizerInvitationEndpoint,
} from "@/lib/invitations/endpoints";
import { listMonitoredTeamsEndpoint, sendRemindersEndpoint } from "@/lib/organizer/teams-endpoints";
import { createOrganizerInvitationEndpoint } from "@/lib/invitations/create-contract";
import { createJudgeInvitationsEndpoint } from "@/lib/invitations/create-judge-contract";
import { createMentorInvitationsEndpoint } from "@/lib/invitations/create-mentor-contract";
import {
  configureRoundMentoringEndpoint,
  listCompetitionMentorsEndpoint,
} from "@/lib/mentoring/endpoints";
import {
  createMentorFeedbackEndpoint,
  createMentorSlotEndpoint,
  deleteMentorSlotEndpoint,
  getMentorBookingSubmissionDraftEndpoint,
  listMentorBookingsEndpoint,
  listMentorSlotsEndpoint,
  updateMentorSlotEndpoint,
} from "@/lib/mentoring/mentor-endpoints";
import {
  cancelTeamMentorBookingEndpoint,
  createTeamMentorBookingEndpoint,
  listAvailableMentorSlotsEndpoint,
  listTeamMentorBookingsEndpoint,
  listTeamMentorFeedbacksEndpoint,
} from "@/lib/mentoring/team-endpoints";
import {
  getJudgeConflictsEndpoint,
  putJudgeConflictsEndpoint,
} from "@/lib/judging/conflicts-endpoints";
import { revokeJudgeInvitationEndpoint } from "@/lib/judging/revoke-endpoint";
import { listCompetitionJudgesEndpoint } from "@/lib/judging/judges-endpoints";
import { reviewJudgeFacultyEndpoint } from "@/lib/judging/faculty-review-endpoints";
import { listRoundJudgeAssignmentsEndpoint } from "@/lib/judging/assignments-endpoints";
import {
  createJudgeAssignmentsEndpoint,
  replaceJudgeAssignmentEndpoint,
  unlockJudgeScoreEndpoint,
} from "@/lib/judging/assignment-write-endpoints";
import {
  getJudgeAssignmentEndpoint,
  listJudgeAssignmentsEndpoint,
  lockJudgeScoreEndpoint,
  saveJudgeScoreEndpoint,
} from "@/lib/judging/score-endpoints";
import {
  readCouncilEndpoint,
  changeCouncilEndpoint,
  listRoundRankingsEndpoint,
  previewRoundDraftResultsEndpoint,
  saveRoundDraftResultsEndpoint,
} from "@/lib/judging/results-endpoints";
import {
  listOrganizerMembersEndpoint,
  revokeOrganizerMemberEndpoint,
  updateOrganizerMemberEndpoint,
} from "@/lib/organizer/members/endpoints";

import {
  listAdminAuditLogsEndpoint,
  verifyAdminAuditLogIntegrityEndpoint,
} from "@/lib/admin/audit-logs/endpoints";
import {
  decideModerationAppealEndpoint,
  listModerationAppealsEndpoint,
  listModerationReportsEndpoint,
  resolveModerationReportEndpoint,
} from "@/lib/moderation/endpoints";
import {
  createAdminEmailDomainEndpoint,
  listAdminEmailDomainsEndpoint,
  updateAdminEmailDomainEndpoint,
} from "@/lib/admin/email-domains/endpoints";
import {
  listAdminOrganizerUnitsEndpoint,
  reviewAdminOrganizerUnitEndpoint,
} from "@/lib/admin/organizer-units/endpoints";
import {
  listAdminUsersVerificationEndpoint,
  verifyAdminUserEndpoint,
} from "@/lib/admin/users/endpoints";
import {
  listSystemRolesEndpoint,
  updateSystemRoleEndpoint,
} from "@/lib/admin/system-roles/endpoints";
import {
  createConsentsEndpoint,
  devLoginEndpoint,
  getSessionEndpoint,
  listDevAccountsEndpoint,
  logoutEndpoint,
  oidcCallbackEndpoint,
  oidcStartEndpoint,
} from "@/lib/auth/endpoints";
import { trialEndpoint } from "@/lib/drop/trial-endpoint";
import { revealModerationIdentityEndpoint } from "@/lib/moderation/identity-reveal-endpoint";
import { exportCompetitionReportEndpoint } from "@/lib/exports/report-endpoints";
import { extendRoundDeadlineEndpoint } from "@/lib/rounds/extension-endpoint";
import {
  getCompetitionBannerEndpoint,
  getCompetitionDetailEndpoint,
  getCompetitionRulesFileEndpoint,
  listCompetitionsEndpoint,
} from "@/lib/competitions/endpoints";
import {
  createRegistrationEndpoint,
  deleteRegistrationEndpoint,
  getMyRegistrationEndpoint,
  listDropSessionsEndpoint,
  updateRegistrationEndpoint,
} from "@/lib/drop/endpoints";
import { healthLiveEndpoint, healthReadyEndpoint } from "@/lib/health/endpoints";
import { getDropRoomOutcomeEndpoint, submitDropChoiceEndpoint } from "@/lib/drop/choice-endpoints";
import {
  closeSavedConnectionEndpoint,
  markSavedConnectionReadEndpoint,
  listSavedConnectionsEndpoint,
  listSavedMessagesEndpoint,
  listTakeawayCardsEndpoint,
  sendSavedMessageEndpoint,
} from "@/lib/saved-connections/endpoints";
import { getDropRoomEndpoint } from "@/lib/drop/room-endpoints";
import {
  listUniversitiesEndpoint,
  requestSchoolEmailOtpEndpoint,
  updateStudentIdentityEndpoint,
  verifySchoolEmailOtpEndpoint,
} from "@/lib/me/endpoints";
import { meProfileEndpoints } from "@/lib/me/profile-endpoints";
import {
  listOrganizerUnverifiedStudentsEndpoint,
  verifyOrganizerStudentEndpoint,
} from "@/lib/organizer/student-verification/endpoints";
import {
  createOrganizerCompetitionEndpoint,
  getOrganizerCompetitionEndpoint,
  listOrganizerCompetitionsEndpoint,
  publishOrganizerCompetitionEndpoint,
  archiveOrganizerCompetitionEndpoint,
  deleteOrganizerCompetitionEndpoint,
  updateOrganizerCompetitionEndpoint,
  deleteOrganizerCompetitionBannerEndpoint,
  uploadOrganizerCompetitionBannerEndpoint,
  uploadOrganizerCompetitionRulesFileEndpoint,
} from "@/lib/organizer/competitions/endpoints";
import {
  deleteOrganizerRoundEndpoint,
  updateOrganizerRoundStatusEndpoint,
} from "@/lib/organizer/rounds/endpoints";
import {
  createPushSubscriptionEndpoint,
  deletePushSubscriptionEndpoint,
  getNotificationPreferencesEndpoint,
  listNotificationsEndpoint,
  markNotificationsReadEndpoint,
  updateNotificationPreferencesEndpoint,
} from "@/lib/notifications/endpoints";
import { getPublicResultsEndpoint, publishRoundResultsEndpoint } from "@/lib/results/endpoints";
import {
  getTeamCertificateEndpoint,
  getTeamResultsEndpoint,
  setTeamPostChoiceEndpoint,
} from "@/lib/results/team-results-endpoints";
import {
  advisorDecisionEndpoint,
  createCompetitionDraftEndpoint,
  createResearchProjectEndpoint,
  createTeamResearchDraftEndpoint,
  listResearchAdvisorsEndpoint,
  listResearchUnitsEndpoint,
  submitResearchProjectEndpoint,
  unitDecisionEndpoint,
  updateResearchProjectEndpoint,
} from "@/lib/research/endpoints";
import { createReportEndpoint } from "@/lib/reports/endpoint";
import {
  createDataRequestEndpoint,
  getDataRequestEndpoint,
  listDataRequestsEndpoint,
} from "@/lib/data-requests/endpoints";
import { createAppealEndpoint, listMySanctionsEndpoint } from "@/lib/sanctions/endpoints";
import {
  createAliasBlockEndpoint,
  deleteAliasBlockEndpoint,
  listAliasBlocksEndpoint,
} from "@/lib/alias-blocks/endpoints";
import {
  createTeamEndpoint,
  createTeamFromContactEndpoint,
  getTeamSpaceEndpoint,
  joinTeamByCodeEndpoint,
  joinTeamByLinkEndpoint,
  regenerateTeamInviteCodeEndpoint,
  removeTeamMemberEndpoint,
  transferTeamLeaderEndpoint,
} from "@/lib/teams/endpoints";
import {
  acquireSubmissionFieldLockEndpoint,
  initRoundSubmissionEndpoint,
  listSubmissionVersionsEndpoint,
  openRoundSubmissionEndpoint,
  preflightSubmissionEndpoint,
  fixSubmissionLinkEndpoint,
  releaseSubmissionFieldLockEndpoint,
  restoreSubmissionVersionEndpoint,
  saveSubmissionDraftEndpoint,
  submitSubmissionEndpoint,
} from "@/lib/submissions/endpoints";

import {
  deleteSubmissionFileEndpoint,
  downloadSubmissionFileEndpoint,
  uploadSubmissionFileEndpoint,
} from "@/lib/submissions/file-endpoints";

import { defineEndpoint, type Endpoint } from "./endpoint";

// Danh mục endpoint đưa vào tài liệu OpenAPI. Mỗi task thêm endpoint thì khai báo bằng
// `defineEndpoint` (thường cạnh route.ts của mình) rồi thêm vào mảng `apiEndpoints` dưới đây.

export const getOpenApiDocument = defineEndpoint({
  method: "get",
  path: "/api/v1/openapi.json",
  operationId: "API-132",
  summary: "Tài liệu OpenAPI 3.1 của toàn bộ REST API",
  description: "Swagger UI tại `/api/docs` đọc tài liệu này.",
  tags: ["Hệ thống"],
  response: {
    status: 200,
    description: "Tài liệu OpenAPI 3.1",
    schema: z.object({ openapi: z.literal("3.1.0") }).loose(),
  },
});

export const apiEndpoints: readonly Endpoint[] = [
  adminN11StatsEndpoint,
  organizerCompetitionStatsEndpoint,
  readReviewEndpoint,
  writeReviewEndpoint,
  createOrganizerUnitEndpoint,
  listOrganizerCompetitionsEndpoint,
  createOrganizerCompetitionEndpoint,
  getOrganizerCompetitionEndpoint,
  updateOrganizerCompetitionEndpoint,
  publishOrganizerCompetitionEndpoint,
  archiveOrganizerCompetitionEndpoint,
  deleteOrganizerCompetitionEndpoint,
  uploadOrganizerCompetitionRulesFileEndpoint,
  uploadOrganizerCompetitionBannerEndpoint,
  deleteOrganizerCompetitionBannerEndpoint,
  deleteOrganizerRoundEndpoint,
  updateOrganizerRoundStatusEndpoint,
  listOrganizerUnitsEndpoint,
  updateOrganizerUnitEndpoint,
  acceptOrganizerInvitationEndpoint,
  previewOrganizerInvitationEndpoint,
  listOrganizerMembersEndpoint,
  createOrganizerInvitationEndpoint,
  createJudgeInvitationsEndpoint,
  createMentorInvitationsEndpoint,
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
  getJudgeConflictsEndpoint,
  putJudgeConflictsEndpoint,
  listCompetitionJudgesEndpoint,
  reviewJudgeFacultyEndpoint,
  listRoundJudgeAssignmentsEndpoint,
  createJudgeAssignmentsEndpoint,
  replaceJudgeAssignmentEndpoint,
  unlockJudgeScoreEndpoint,
  readCouncilEndpoint,
  changeCouncilEndpoint,
  listRoundRankingsEndpoint,
  exportCompetitionReportEndpoint,
  saveRoundDraftResultsEndpoint,
  previewRoundDraftResultsEndpoint,
  listJudgeAssignmentsEndpoint,
  getJudgeAssignmentEndpoint,
  saveJudgeScoreEndpoint,
  lockJudgeScoreEndpoint,
  revokeJudgeInvitationEndpoint,
  updateOrganizerMemberEndpoint,
  revokeOrganizerMemberEndpoint,
  ...feedEndpoints,
  listMySubmissionDeadlinesEndpoint,
  ...connectionEndpoints,
  ...publicLandingEndpoints,
  oidcStartEndpoint,
  oidcCallbackEndpoint,
  createConsentsEndpoint,
  getSessionEndpoint,
  logoutEndpoint,
  listDevAccountsEndpoint,
  devLoginEndpoint,
  listUniversitiesEndpoint,
  updateStudentIdentityEndpoint,
  requestSchoolEmailOtpEndpoint,
  verifySchoolEmailOtpEndpoint,
  listAdminEmailDomainsEndpoint,
  listAdminOrganizerUnitsEndpoint,
  reviewAdminOrganizerUnitEndpoint,
  listAdminUsersVerificationEndpoint,
  verifyAdminUserEndpoint,
  listSystemRolesEndpoint,
  updateSystemRoleEndpoint,
  createAdminEmailDomainEndpoint,
  updateAdminEmailDomainEndpoint,
  listAdminAuditLogsEndpoint,
  verifyAdminAuditLogIntegrityEndpoint,
  listModerationReportsEndpoint,
  resolveModerationReportEndpoint,
  listModerationAppealsEndpoint,
  decideModerationAppealEndpoint,
  revealModerationIdentityEndpoint,
  listMonitoredTeamsEndpoint,
  sendRemindersEndpoint,
  listOrganizerUnverifiedStudentsEndpoint,
  verifyOrganizerStudentEndpoint,
  listCompetitionsEndpoint,
  getCompetitionDetailEndpoint,
  getCompetitionRulesFileEndpoint,
  getCompetitionBannerEndpoint,
  publishRoundResultsEndpoint,
  getTeamResultsEndpoint,
  setTeamPostChoiceEndpoint,
  getTeamCertificateEndpoint,
  createTeamEndpoint,
  createTeamFromContactEndpoint,
  getTeamSpaceEndpoint,
  regenerateTeamInviteCodeEndpoint,
  joinTeamByCodeEndpoint,
  joinTeamByLinkEndpoint,
  removeTeamMemberEndpoint,
  transferTeamLeaderEndpoint,
  trialEndpoint,
  getPublicResultsEndpoint,
  extendRoundDeadlineEndpoint,
  openRoundSubmissionEndpoint,
  initRoundSubmissionEndpoint,
  saveSubmissionDraftEndpoint,
  acquireSubmissionFieldLockEndpoint,
  releaseSubmissionFieldLockEndpoint,
  listSubmissionVersionsEndpoint,
  restoreSubmissionVersionEndpoint,
  preflightSubmissionEndpoint,
  submitSubmissionEndpoint,
  uploadSubmissionFileEndpoint,
  downloadSubmissionFileEndpoint,
  deleteSubmissionFileEndpoint,
  fixSubmissionLinkEndpoint,
  listDropSessionsEndpoint,
  createRegistrationEndpoint,
  updateRegistrationEndpoint,
  deleteRegistrationEndpoint,
  getMyRegistrationEndpoint,
  healthLiveEndpoint,
  healthReadyEndpoint,
  getDropRoomEndpoint,
  submitDropChoiceEndpoint,
  getDropRoomOutcomeEndpoint,
  listTakeawayCardsEndpoint,
  listSavedConnectionsEndpoint,
  listSavedMessagesEndpoint,
  sendSavedMessageEndpoint,
  closeSavedConnectionEndpoint,
  markSavedConnectionReadEndpoint,
  listNotificationsEndpoint,
  markNotificationsReadEndpoint,
  getNotificationPreferencesEndpoint,
  updateNotificationPreferencesEndpoint,
  createPushSubscriptionEndpoint,
  deletePushSubscriptionEndpoint,
  createReportEndpoint,
  createAppealEndpoint,
  createDataRequestEndpoint,
  getDataRequestEndpoint,
  listDataRequestsEndpoint,
  listMySanctionsEndpoint,
  createAliasBlockEndpoint,
  deleteAliasBlockEndpoint,
  listAliasBlocksEndpoint,
  createResearchProjectEndpoint,
  updateResearchProjectEndpoint,
  submitResearchProjectEndpoint,
  advisorDecisionEndpoint,
  unitDecisionEndpoint,
  createCompetitionDraftEndpoint,
  createTeamResearchDraftEndpoint,
  listResearchUnitsEndpoint,
  listResearchAdvisorsEndpoint,
  ...researchInvitationEndpoints,
  ...meProfileEndpoints,
  getOpenApiDocument,
];
