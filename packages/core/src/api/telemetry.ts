// Nhật ký có cấu trúc dùng chung cho Web và Realtime (N13, QT12, T-082). Mọi dòng log là một đối tượng
// JSON, trường cho phép liệt kê rõ ràng: không bao giờ serialize Request, socket, payload hay giá trị bị ném
// (có thể chứa token, cookie, OTP, email, nội dung riêng tư).
import { createHmac } from "node:crypto";

import { ConfigError } from "../env";

import type { ErrorCode } from "./error-catalog";

export type LogLevel = "info" | "warn" | "error";

interface Observation {
  service: "web" | "realtime";
  event: "http" | "handshake" | "disconnect" | "message";
  correlationId: string;
  durationMs: number;
  status: number;
  operationId?: string;
  errorCode?: ErrorCode;
  userId?: string;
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
  const { service, event, correlationId, status, durationMs, operationId, errorCode, userId } =
    data;
  return JSON.stringify({
    timestamp: at.toISOString(),
    service,
    event,
    correlationId,
    status,
    durationMs: Math.max(0, Math.round(durationMs)),
    operationId,
    errorCode,
    level: observationLevel(status, errorCode),
    actor: userId ? pseudonym(userId) : undefined,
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

const MAX_STACK_FRAMES = 10;
const MAX_CAUSE_DEPTH = 3;

interface ErrorSummary {
  name: string;
  code?: string;
  frames: string[];
  cause?: ErrorSummary;
}

/**
 * Tóm tắt lỗi để chẩn đoán mà không rò dữ liệu: chỉ tên, mã (ECONNREFUSED, P2002...) và các dòng
 * `at ...` của stack. Bỏ `message` vì lỗi từ thư viện (Prisma, SMTP) có thể chứa giá trị truy vấn như email.
 */
export function summarizeError(error: unknown, depth = 0): ErrorSummary {
  if (!(error instanceof Error)) return { name: typeof error, frames: [] };
  const code = (error as { code?: unknown }).code;
  const frames = (error.stack ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("at "))
    .slice(0, MAX_STACK_FRAMES);
  return {
    name: error.name,
    ...(typeof code === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(code) ? { code } : {}),
    frames,
    ...(error.cause !== undefined && depth < MAX_CAUSE_DEPTH
      ? { cause: summarizeError(error.cause, depth + 1) }
      : {}),
  };
}

export interface DiagnosticLine {
  service: "web" | "realtime" | "worker";
  level: LogLevel;
  /** Thông điệp do mã của ta viết, không chứa dữ liệu người dùng. */
  msg: string;
  correlationId?: string;
  error?: unknown;
}

export function diagnosticJson(line: DiagnosticLine, at: Date): string {
  return JSON.stringify({
    timestamp: at.toISOString(),
    service: line.service,
    level: line.level,
    msg: line.msg,
    correlationId: line.correlationId,
    error: line.error === undefined ? undefined : summarizeError(line.error),
  });
}

/** Logger JSON cho tiến trình dài (Realtime): cùng định dạng với log yêu cầu, một dòng một đối tượng. */
export function createJsonLogger(
  service: DiagnosticLine["service"],
  sink: Pick<Console, "info" | "warn" | "error"> = console,
  now: () => Date = () => new Date(),
) {
  const write = (level: LogLevel, msg: string, error?: unknown): void => {
    sink[level](diagnosticJson({ service, level, msg, error }, now()));
  };
  return {
    info: (msg: string) => write("info", msg),
    warn: (msg: string) => write("warn", msg),
    error: (msg: string, error?: unknown) => write("error", msg, error),
  };
}
