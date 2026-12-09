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
