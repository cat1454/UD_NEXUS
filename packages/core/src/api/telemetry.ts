// Nhật ký có cấu trúc dùng chung cho Web và Realtime (N13, QT12, T-082). Mọi dòng log là một đối tượng
// JSON, trường cho phép liệt kê rõ ràng: không bao giờ serialize Request, socket, payload hay giá trị bị ném
// (có thể chứa token, cookie, OTP, email, nội dung riêng tư).
import { createHmac } from "node:crypto";

import { ConfigError } from "../env";

import { isSafeCorrelationId } from "./correlation";

import type { ErrorCode } from "./error-catalog";

export type LogLevel = "info" | "warn" | "error";

interface Observation {
  service: "web" | "realtime";
  event: "http" | "handshake" | "disconnect" | "message";
  correlationId: string;
  durationMs: number;
  status: number;
  method?: string;
  route?: string;
  operationId?: string;
  errorCode?: ErrorCode;
  userId?: string;
  error?: unknown;
}

/** Mức của một quan sát: 5xx do lỗi không lường trước là error, 4xx và 5xx có chủ đích là warn. */
export function observationLevel(status: number, errorCode?: ErrorCode): LogLevel {
  if (status >= 500 && errorCode === "INTERNAL_ERROR") return "error";
  return status >= 400 ? "warn" : "info";
}

export function observationJson(
  data: Observation,
  at: Date,
  pseudonym: (id: string) => string | undefined,
): string {
  const {
    service,
    event,
    correlationId,
    status,
    durationMs,
    method,
    route,
    operationId,
    errorCode,
    userId,
    error,
  } = data;
  return JSON.stringify({
    timestamp: at.toISOString(),
    service,
    event,
    correlationId,
    status,
    durationMs: Math.max(0, Math.round(durationMs)),
    method,
    route,
    operationId,
    errorCode,
    level: observationLevel(status, errorCode),
    actor: userId ? pseudonym(userId) : undefined,
    error: error === undefined || status < 500 ? undefined : summarizeError(error),
  });
}

export const LOG_HMAC_KEY_MIN_LENGTH = 32;

/**
 * Khóa HMAC ẩn danh hóa định danh người dùng trong log (`LOG_HMAC_KEY`). Trả `undefined` khi không đặt:
 * log bỏ trường `actor` thay vì ghi định danh thật hay hash trần có thể dò ngược. Đặt nhưng ngắn hơn
 * {@link LOG_HMAC_KEY_MIN_LENGTH} ký tự là lỗi cấu hình. Thông báo lỗi không chứa giá trị khóa.
 */
export function readLogHmacKey(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const raw = env.LOG_HMAC_KEY?.trim();
  if (raw === undefined || raw === "") return undefined;
  if (raw.length < LOG_HMAC_KEY_MIN_LENGTH) {
    throw new ConfigError(
      `LOG_HMAC_KEY phải dài ít nhất ${LOG_HMAC_KEY_MIN_LENGTH} ký tự.`,
      'Sinh khóa bằng "openssl rand -hex 32" hoặc để trống để log không ghi định danh người dùng.',
    );
  }
  return raw;
}

/** HMAC-SHA256 có khóa của định danh người dùng; cùng khóa thì cùng người cho cùng kết quả. */
export function pseudonymizeUserId(userId: string, key: string): string {
  return createHmac("sha256", key).update(userId).digest("hex");
}

const LOG_REF_HEX_LENGTH = 16;

/**
 * Tham chiếu rút gọn của một ID nghiệp vụ (phiên, phòng, sự kiện Outbox, job) để nối các dòng log mà không
 * ghi ID thô: 16 ký tự hex đầu của HMAC-SHA256 theo `LOG_HMAC_KEY`.
 */
export function logRef(id: string, key: string): string {
  return pseudonymizeUserId(id, key).slice(0, LOG_REF_HEX_LENGTH);
}

const MAX_STACK_FRAMES = 10;
const MAX_CAUSE_DEPTH = 3;
const MAX_AGGREGATE_ERRORS = 5;

interface ErrorSummary {
  name: string;
  code?: string;
  frames: string[];
  cause?: ErrorSummary;
  errors?: ErrorSummary[];
}

/**
 * Tóm tắt lỗi để chẩn đoán mà không rò dữ liệu: chỉ tên, mã (ECONNREFUSED, P2002...) và các dòng
 * `at ...` của stack. Bỏ `message` vì lỗi từ thư viện (Prisma, SMTP) có thể chứa giá trị truy vấn như email.
 * Giữ `errors` của AggregateError (Node 22 Happy Eyeballs TCP) để không mất mã ECONNREFUSED/ETIMEDOUT.
 */
export function summarizeError(error: unknown, depth = 0): ErrorSummary {
  if (!(error instanceof Error)) return { name: typeof error, frames: [] };
  const code = (error as { code?: unknown }).code;
  const frames = (error.stack ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("at "))
    .slice(0, MAX_STACK_FRAMES);
  const subErrors =
    error instanceof AggregateError && error.errors.length > 0 && depth < MAX_CAUSE_DEPTH
      ? error.errors.slice(0, MAX_AGGREGATE_ERRORS).map((item) => summarizeError(item, depth + 1))
      : undefined;
  return {
    name: error.name,
    ...(typeof code === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(code) ? { code } : {}),
    frames,
    ...(error.cause !== undefined && depth < MAX_CAUSE_DEPTH
      ? { cause: summarizeError(error.cause, depth + 1) }
      : {}),
    ...(subErrors === undefined ? {} : { errors: subErrors }),
  };
}

export interface DiagnosticLine {
  service: "web" | "realtime" | "worker";
  level: LogLevel;
  /** Thông điệp do mã của ta viết, không chứa dữ liệu người dùng. */
  msg: string;
  correlationId?: string;
  error?: unknown;
  /** ID nghiệp vụ thô; chỉ ghi dạng {@link logRef} khi có khóa, thiếu khóa thì bỏ. */
  refs?: Readonly<Record<string, string>>;
}

/** Ngữ cảnh tùy chọn của một dòng log chẩn đoán. */
export interface LogContext {
  correlationId?: string;
  refs?: Readonly<Record<string, string>>;
}

function hashedRefs(
  refs: Readonly<Record<string, string>> | undefined,
  key: string | undefined,
): Record<string, string> | undefined {
  if (refs === undefined || key === undefined) return undefined;
  const entries = Object.entries(refs).map(([name, id]) => [name, logRef(id, key)] as const);
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

export function diagnosticJson(line: DiagnosticLine, at: Date, refKey?: string): string {
  return JSON.stringify({
    timestamp: at.toISOString(),
    service: line.service,
    level: line.level,
    msg: line.msg,
    correlationId: isSafeCorrelationId(line.correlationId) ? line.correlationId : undefined,
    refs: hashedRefs(line.refs, refKey),
    error: line.error === undefined ? undefined : summarizeError(line.error),
  });
}

export interface JsonLogger {
  info(msg: string, context?: LogContext): void;
  warn(msg: string, context?: LogContext): void;
  error(msg: string, error?: unknown, context?: LogContext): void;
}

/**
 * Logger JSON cho tiến trình dài (Realtime, Worker): cùng định dạng với log yêu cầu, một dòng một đối
 * tượng. `refKey` đọc khóa lúc ghi, để tiến trình tạo logger trước rồi mới nạp `LOG_HMAC_KEY`.
 */
export function createJsonLogger(
  service: DiagnosticLine["service"],
  sink: Pick<Console, "info" | "warn" | "error"> = console,
  now: () => Date = () => new Date(),
  refKey: () => string | undefined = () => undefined,
): JsonLogger {
  const write = (level: LogLevel, msg: string, error?: unknown, context?: LogContext): void => {
    sink[level](diagnosticJson({ service, level, msg, error, ...context }, now(), refKey()));
  };
  return {
    info: (msg, context) => write("info", msg, undefined, context),
    warn: (msg, context) => write("warn", msg, undefined, context),
    error: (msg, error, context) => write("error", msg, error, context),
  };
}
