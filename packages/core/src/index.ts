// Quy tắc nghiệp vụ dùng chung cho Web, Realtime, Worker.
// Chỉ chứa hàm thuần: không import Next.js, Prisma, Socket.IO hay BullMQ (xem 04-phuong-phap.md).
export { ConfigError, describeListenError, readOrigin, readPort, readRedisUrl } from "./env";
export {
  HEALTH_CHECK_TIMEOUT_MS,
  HEALTH_LIVE_PATH,
  HEALTH_READY_PATH,
  checkReadiness,
  respondHealth,
  withSingleFlight,
  type HealthCheck,
  type HealthCheckStatus,
  type HealthHttpResponse,
  type ReadinessOptions,
  type ReadinessReport,
} from "./health";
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
  DROP_ALIAS_ANIMALS,
  DROP_AXIS_LABELS,
  DROP_TEAMMATE_LABEL,
  assignDropAliases,
  type DropAliasSubject,
} from "./drop/alias";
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
  SENSITIVE_IDLE_MINUTES,
  SESSION_TOUCH_INTERVAL_MS,
  initialSessionTimes,
  isSensitiveSessionRole,
  renewSessionExpiry,
  sessionScopeOf,
  sessionState,
  tightenSessionForSensitiveRole,
  type RenewableSession,
  type SessionRenewal,
  type SessionRole,
  type SessionScope,
  type SessionStateName,
  type SessionTightening,
  type SessionTimes,
  type SessionTimesSnapshot,
} from "./auth/session-policy";
export {
  SCHOOL_EMAIL_OTP_HOUR_WINDOW_SECONDS,
  SCHOOL_EMAIL_OTP_MAX_ATTEMPTS,
  SCHOOL_EMAIL_OTP_MAX_PER_HOUR,
  SCHOOL_EMAIL_OTP_RESEND_SECONDS,
  SCHOOL_EMAIL_OTP_TTL_SECONDS,
  STUDENT_CODE_MAX_LENGTH,
  normalizeSchoolEmail,
  schoolEmailCooldownKey,
  schoolEmailHourlyKey,
  schoolEmailOtpKey,
  schoolEmailTargetCooldownKey,
  schoolEmailTargetHourlyKey,
} from "./auth/school-email";
