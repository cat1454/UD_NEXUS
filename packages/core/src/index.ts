// Quy tắc nghiệp vụ dùng chung cho Web, Realtime, Worker.
// Chỉ chứa hàm thuần: không import Next.js, Prisma, Socket.IO hay BullMQ (xem 04-phuong-phap.md).
export { ConfigError, describeListenError, readOrigin, readPort } from "./env";
export {
  DROP_AXES,
  DropMatchingInputError,
  matchDropSession,
  type DropAliasBlock,
  type DropAxis,
  type DropExclusion,
  type DropExclusionReason,
  type DropFilterStatus,
  type DropIndividualRegistration,
  type DropMatchResult,
  type DropMatchingInput,
  type DropParticipantPlan,
  type DropRegistration,
  type DropRoomKind,
  type DropRoomPlan,
  type DropSide,
  type DropTeamMember,
  type DropTeamRegistration,
  type DropTeamSnapshot,
} from "./drop/matching";
export {
  DROP_FILTER_REASONS,
  STATEMENT_MAX_LENGTH,
  STATEMENT_MIN_LENGTH,
  dropStatementSchema,
  filterStatement,
  type DropFilterReason,
  type StatementFilterInput,
  type StatementFilterResult,
} from "./drop/statement-filter";
export {
  detectPersonalInfo,
  type PersonalInfoKind,
  type PersonalInfoMatch,
} from "./drop/personal-info";
export { codePointLength, normalizeStatement } from "./drop/text";
export {
  ApiError,
  ERROR_CATALOG,
  errorBodySchema,
  isErrorCode,
  toErrorBody,
  type ApiErrorOptions,
  type ErrorBody,
  type ErrorCatalogEntry,
  type ErrorCode,
  type ErrorContext,
} from "./api/errors";
export { CORRELATION_ID_HEADER, resolveCorrelationId } from "./api/correlation";
export {
  PAGE_MAX,
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
  cursorPageSchema,
  cursorQuerySchema,
  pageMeta,
  pageMetaSchema,
  pageQuerySchema,
  paginatedSchema,
  queryArray,
  toSkipTake,
  type CursorQuery,
  type PageMeta,
  type PageQuery,
} from "./api/pagination";
export { validationError, type FieldIssue, type InputLocation } from "./api/validation";
export { DEFAULT_RETURN_TO, sanitizeReturnTo } from "./api/return-to";
export {
  VERIFICATION_STATUSES,
  decideOidcVerification,
  emailDomainOf,
  type CurrentIdentity,
  type EmailDomainMatch,
  type OidcVerificationDecision,
  type OidcVerificationDenyReason,
  type OidcVerificationInput,
  type VerificationStatus,
} from "./auth/verification";
export {
  CONSENT_POLICY_VERSION,
  CONSENT_PURPOSES,
  REQUIRED_CONSENT_PURPOSE,
  isConsentRequired,
  planConsentGrants,
  type ConsentGrantPlan,
  type ConsentPurpose,
  type ConsentState,
  type ExistingConsent,
} from "./auth/consent";
export {
  EMAIL_DOMAIN_ACCOUNT_TYPES,
  EMAIL_DOMAIN_AUDIT_ACTIONS,
  EMAIL_DOMAIN_MAX_LENGTH,
  EMAIL_DOMAIN_PROVIDERS,
  PUBLIC_CONSUMER_EMAIL_DOMAINS,
  SHARED_REGISTRY_SUFFIX_DOMAINS,
  TENANT_ID_MAX_LENGTH,
  decideEmailDomainUpdateAction,
  emailDomainNameSchema,
  hasEmailDomainSnapshotChanged,
  isEmailDomainActiveForGoogleOidc,
  isEmailDomainActiveForOtp,
  isPublicConsumerEmailDomain,
  isValidEmailDomainSyntax,
  normalizeEmailDomain,
  normalizeTenantId,
  tenantIdSchema,
  toEmailDomainAuditSnapshot,
  type EmailDomainAccountType,
  type EmailDomainAuditAction,
  type EmailDomainAuditSnapshot,
  type EmailDomainProvider,
  type EmailDomainRuleRecord,
} from "./admin/email-domain";
