// Điểm vào của @ud-nexus/db: Prisma Client (sinh vào src/generated, không commit), hàm tạo kết nối và
// truy vấn đọc dùng chung giữa các app.
export function officialSessions(competitionId: string) {
  return { competitionId, isTrial: false } as const;
}

export { findProfileAchievements, type ProfileAchievement } from "./profile-achievements";
export { createPrismaClient, PrismaClient } from "./client";
export { cancelPendingApplications, settleJoinedMember } from "./team-recruitment";
export {
  findAccessGrants,
  type OrganizerUnitGrantRow,
  type ScopedAccessGrants,
} from "./access-grants";
export {
  demoteUnitCompetitionRoles,
  lockCompetitionOrganizerRoles,
  revokeUnitCompetitionRoles,
  type CompetitionOrganizerRef,
  type LockedCompetitionOrganizerRoles,
  type OrganizerRoleLock,
  listCompetitionOrganizers,
  type ActiveCompetitionOrganizer,
} from "./competition-organizers";
export {
  findDropRoomOutcome,
  findDueDropRoomIds,
  resolveDropRoom,
  submitDropChoice,
  type DropChoiceRules,
  type DropChoiceValue,
  type DropRoomOutcomeRow,
  type DropRoomTimingRow,
  type DropResolveRules,
  type OutcomeDecision,
  type RecheckFacts,
  type ResolveDropRoomResult,
  type SubmitDropChoiceResult,
} from "./drop-choice";
export {
  closeSavedConnection,
  closeSavedConnectionsBetween,
  createSavedMessage,
  expireSavedConnections,
  findSavedConnectionAccess,
  hasSavedMessage,
  listSavedConnections,
  listSavedMessages,
  listTakeawayCards,
  type NewSavedMessageRow,
  type SavedConnectionAccessRow,
} from "./saved-connection";
export {
  insertDropUserMessage,
  type NewDropMessage,
  findDropRoomMembership,
  findDropRoomSnapshot,
  listDropRoomMessages,
} from "./drop-room";
export {
  createDropMessageReport,
  createFeedReport,
  createSavedConnectionMessageReport,
  type CreateDropMessageReportInput,
  type CreateDropMessageReportResult,
} from "./moderation-reports";
export {
  REDACTED_CONTENT,
  findAccountDeletionBlocker,
  processAccountDeletion,
  redactReleasedContent,
  type AccountDeletionResult,
} from "./account-deletion";
export { collectPersonalData, type PersonalDataExport } from "./personal-data";
export {
  PURGEABLE_MESSAGE_KINDS,
  purgeExpiredAuthSessions,
  purgeExpiredMessages,
  type PurgeBatch,
  type PurgeableMessageKind,
} from "./retention";
export {
  markChannelRead,
  summarizeChannelUnread,
  type ChannelUnreadSummary,
  type ConnectionKind,
  type MarkChannelReadResult,
} from "./connection-unread";
export { Prisma } from "./generated/prisma/client";
export type * from "./generated/prisma/models";
export { officialFiles } from "./submission-file-manifest";
export { enqueueEvent, type NewEvent } from "./outbox";
export { lockSubmissionForUpdate } from "./submission-lock";
export { findOfficialSubmissionVersion } from "./submission";
export {
  getCompetitionN11Sources,
  getSystemN11Sources,
  type N11CountPair,
  type N11MetricSources,
  type N11SetupSource,
  type N11SystemSources,
  type N11UniversityRate,
} from "./n11-statistics";
export {
  getCompetitionStatistics,
  getCompetitionStatisticsOptions,
  type CompetitionStatistics,
  type CompetitionStatisticsCounts,
  type CompetitionStatisticsGroupBy,
  type CompetitionStatisticsOptions,
} from "./competition-statistics";
export {
  createPrismaFeedChannelStore,
  closeFeedConnectionsForBlock,
  findFeedChannelAccess,
  type FeedChannelAccess,
  type FeedChannelRow,
} from "./feed-channel-store";
export {
  appendAuditLog,
  appendOrganizerMemberAudit,
  toAuditCorrelationId,
  verifyAuditLogIntegrity,
  type AuditLogInput,
  type AuditLogRange,
  type AuditLogIntegrity,
  type OrganizerMemberAuditInput,
  type VerifyAuditLogOptions,
  canonicalAuditJson,
  hashAuditRow,
} from "./audit-log";
export {
  findUnitLeadIds,
  findUnitRecipientIds,
  lockPendingChildUnit,
  recordUnitReview,
  type LockedPendingUnit,
  type UnitReviewRecord,
} from "./organizer-unit-review";
