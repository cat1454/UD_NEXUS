import { z } from "zod";

import { ERROR_CATALOG, type ErrorCode } from "./error-catalog";

export { ERROR_CATALOG, type ErrorCatalogEntry, type ErrorCode } from "./error-catalog";

/** Thân response lỗi thống nhất theo Tab 2 mục 2.1. */
export interface ErrorBody {
  statusCode: number;
  errorCode: ErrorCode;
  message: string;
  hint: string;
  details?: Record<string, unknown>;
  timestamp: string;
  path: string;
  correlationId: string;
}

const errorCodes = Object.keys(ERROR_CATALOG) as [ErrorCode, ...ErrorCode[]];

/** Lược đồ thân response lỗi, dùng để sinh component `ErrorResponse` trong OpenAPI. */
export const errorBodySchema = z
  .object({
    statusCode: z.number().int().min(400).max(599).meta({ example: 400 }),
    errorCode: z.enum(errorCodes).meta({ example: "VALIDATION_ERROR" }),
    message: z.string().meta({ description: "Mô tả lỗi cho người dùng." }),
    hint: z.string().meta({ description: "Hướng dẫn khắc phục cụ thể." }),
    details: z.record(z.string(), z.unknown()).optional().meta({
      description:
        "Siêu dữ liệu theo từng mã lỗi, vd. `fields` của VALIDATION_ERROR, `retryAfterSeconds` của RATE_LIMITED.",
    }),
    // Chuỗi ISO-8601 UTC; khai báo format thay vì z.iso.datetime() để tài liệu không kèm regex dài.
    timestamp: z.string().meta({ format: "date-time", example: "2027-01-09T13:00:00.000Z" }),
    path: z.string().meta({ example: "/api/v1/teams" }),
    correlationId: z.string().meta({
      description: "Trùng header X-Correlation-Id; gửi mã này cho BTC khi báo lỗi.",
    }),
  })
  .meta({ id: "ErrorResponse", description: "Cấu trúc lỗi thống nhất (Tab 2 mục 2.1)." });

export interface ApiErrorOptions {
  /** Ghi đè thông điệp mặc định của danh mục khi cần nói cụ thể hơn. */
  message?: string;
  /** Ghi đè gợi ý mặc định, ví dụ kèm số giây phải chờ. */
  hint?: string;
  /** Siêu dữ liệu có cấu trúc theo từng mã lỗi (trường lỗi, retryAfterSeconds…). */
  details?: Record<string, unknown>;
  /** Lỗi gốc (Prisma, Redis, fetch…) để log phía máy chủ truy được nguyên nhân; không trả cho client. */
  cause?: unknown;
}

export interface ErrorContext {
  path: string;
  correlationId: string;
  now?: Date;
}

export function isErrorCode(value: string): value is ErrorCode {
  return Object.hasOwn(ERROR_CATALOG, value);
}

/** Lỗi nghiệp vụ có mã trong danh mục. Ném ở tầng dịch vụ, bộ xử lý lỗi tập trung đổi thành response. */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly errorCode: ErrorCode;
  readonly hint: string;
  readonly details: Record<string, unknown> | undefined;

  constructor(errorCode: ErrorCode, options: ApiErrorOptions = {}) {
    const entry = ERROR_CATALOG[errorCode];
    super(options.message ?? entry.message, { cause: options.cause });
    this.name = "ApiError";
    this.statusCode = entry.status;
    this.errorCode = errorCode;
    this.hint = options.hint ?? fillHint(entry.hint, options.details);
    this.details = options.details;
  }
}

/**
 * Thay tên trường số trong details bằng giá trị thật, vd. gợi ý thiết kế của RATE_LIMITED
 * "Thử lại sau retryAfterSeconds giây." thành "Thử lại sau 42 giây.".
 */
function fillHint(hint: string, details: Record<string, unknown> | undefined): string {
  if (details === undefined) return hint;
  return Object.entries(details).reduce(
    (text, [key, value]) =>
      typeof value === "number" && Number.isFinite(value) && /^\w+$/.test(key)
        ? text.replaceAll(new RegExp(`\\b${key}\\b`, "g"), String(value))
        : text,
    hint,
  );
}

/** Thân lỗi trong ack Socket.IO: cùng danh mục với REST, không có đường dẫn và mã HTTP. */
export type SocketErrorBody = Pick<
  ErrorBody,
  "errorCode" | "message" | "hint" | "details" | "correlationId"
>;

/** Như {@link toErrorBody} cho ack Socket.IO; lỗi lạ thành INTERNAL_ERROR, không lộ chi tiết. */
export function toSocketError(error: unknown, correlationId: string): SocketErrorBody {
  const { errorCode, message, hint, details } = toErrorBody(error, { path: "", correlationId });
  return { errorCode, message, hint, ...(details ? { details } : {}), correlationId };
}

/**
 * Dựng thân response lỗi. Lỗi không phải `ApiError` thành `INTERNAL_ERROR` và chỉ giữ
 * correlationId: không trả thông điệp gốc, stack trace hay chi tiết nội bộ.
 */
export function toErrorBody(error: unknown, context: ErrorContext): ErrorBody {
  const apiError = error instanceof ApiError ? error : new ApiError("INTERNAL_ERROR");
  return {
    statusCode: apiError.statusCode,
    errorCode: apiError.errorCode,
    message: apiError.message,
    hint: apiError.hint,
    ...(apiError.details === undefined ? {} : { details: apiError.details }),
    timestamp: (context.now ?? new Date()).toISOString(),
    path: context.path,
    correlationId: context.correlationId,
  };
}
