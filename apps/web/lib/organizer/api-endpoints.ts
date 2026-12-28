import {
  deleteCompetitionAppearanceAssetEndpoint,
  updateCompetitionAppearanceEndpoint,
  uploadCompetitionAppearanceAssetEndpoint,
} from "./competitions/appearance-endpoints";
import type { Endpoint } from "@/lib/api/endpoint";

import {
  assignCompetitionOrganizerEndpoint,
  createCompetitionOrganizerInvitationEndpoint,
  listCompetitionOrganizersEndpoint,
  revokeCompetitionOrganizerEndpoint,
} from "./competition-organizers/endpoints";
import { organizerCompetitionStatsEndpoint } from "./competition-stats/endpoints";
import {
  archiveOrganizerCompetitionEndpoint,
  createOrganizerCompetitionEndpoint,
  deleteOrganizerCompetitionBannerEndpoint,
  deleteOrganizerCompetitionEndpoint,
  getOrganizerCompetitionEndpoint,
  listOrganizerCompetitionsEndpoint,
  publishOrganizerCompetitionEndpoint,
  updateOrganizerCompetitionEndpoint,
  uploadOrganizerCompetitionBannerEndpoint,
  uploadOrganizerCompetitionRulesFileEndpoint,
} from "./competitions/endpoints";
import {
  listOrganizerMembersEndpoint,
  revokeOrganizerMemberEndpoint,
  updateOrganizerMemberEndpoint,
} from "./members/endpoints";
import { readReviewEndpoint, writeReviewEndpoint } from "./review-endpoints";
import {
  deleteOrganizerRoundEndpoint,
  updateOrganizerRoundStatusEndpoint,
} from "./rounds/endpoints";
import {
  listOrganizerUnverifiedStudentsEndpoint,
  verifyOrganizerStudentEndpoint,
} from "./student-verification/endpoints";
import { listMonitoredTeamsEndpoint, sendRemindersEndpoint } from "./teams-endpoints";
import {
  createOrganizerUnitEndpoint,
  listParentUnitCandidatesEndpoint,
  listOrganizerUnitsEndpoint,
  updateOrganizerUnitEndpoint,
} from "./units/endpoints";
import {
  deleteUnitLogoEndpoint,
  getUnitEvidenceEndpoint,
  getUnitLogoEndpoint,
  uploadUnitLogoEndpoint,
} from "./units/file-endpoints";
import { listChildUnitsEndpoint, reviewChildUnitEndpoint } from "./child-units/endpoints";

export const organizerApiEndpoints: readonly Endpoint[] = [
  organizerCompetitionStatsEndpoint,
  listOrganizerCompetitionsEndpoint,
  createOrganizerCompetitionEndpoint,
  getOrganizerCompetitionEndpoint,
  updateOrganizerCompetitionEndpoint,
  publishOrganizerCompetitionEndpoint,
  archiveOrganizerCompetitionEndpoint,
  deleteOrganizerCompetitionEndpoint,
  uploadOrganizerCompetitionRulesFileEndpoint,
  uploadOrganizerCompetitionBannerEndpoint,
  updateCompetitionAppearanceEndpoint,
  uploadCompetitionAppearanceAssetEndpoint,
  deleteCompetitionAppearanceAssetEndpoint,
  deleteOrganizerCompetitionBannerEndpoint,
  listCompetitionOrganizersEndpoint,
  createCompetitionOrganizerInvitationEndpoint,
  assignCompetitionOrganizerEndpoint,
  revokeCompetitionOrganizerEndpoint,
  listOrganizerMembersEndpoint,
  updateOrganizerMemberEndpoint,
  revokeOrganizerMemberEndpoint,
  readReviewEndpoint,
  writeReviewEndpoint,
  deleteOrganizerRoundEndpoint,
  updateOrganizerRoundStatusEndpoint,
  listOrganizerUnverifiedStudentsEndpoint,
  verifyOrganizerStudentEndpoint,
  listMonitoredTeamsEndpoint,
  sendRemindersEndpoint,
  uploadUnitLogoEndpoint,
  deleteUnitLogoEndpoint,
  getUnitLogoEndpoint,
  getUnitEvidenceEndpoint,
  createOrganizerUnitEndpoint,
  listParentUnitCandidatesEndpoint,
  listOrganizerUnitsEndpoint,
  updateOrganizerUnitEndpoint,
  listChildUnitsEndpoint,
  reviewChildUnitEndpoint,
];
