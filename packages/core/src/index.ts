// Quy tắc nghiệp vụ dùng chung cho Web, Realtime, Worker.
// Chỉ chứa hàm thuần: không import Next.js, Prisma, Socket.IO hay BullMQ (xem 04-phuong-phap.md).
export { ConfigError, describeListenError, readOrigin, readPort } from "./env";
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
