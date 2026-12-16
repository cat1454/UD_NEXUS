// Log yêu cầu HTTP có cấu trúc của Web (N13, QT12, T-082): một dòng JSON mỗi response, cùng
// correlationId với header `X-Correlation-Id` và thân lỗi. Định danh người dùng chỉ ghi dạng HMAC có khóa.
import {
  diagnosticJson,
  observationJson,
  observationLevel,
  pseudonymizeUserId,
  readLogHmacKey,
  summarizeError,
  type ErrorCode,
  type LogContext,
} from "@ud-nexus/core";

const actors = new WeakMap<Request, string>();
let warnedAboutKey = false;

/** Ghi nhận người dùng của yêu cầu sau khi xác thực phiên; chỉ giữ trong bộ nhớ theo yêu cầu. */
export function bindActor(request: Request, id: string): void {
  actors.set(request, id);
}

/**
 * Khóa HMAC từ `LOG_HMAC_KEY`. Thiếu hoặc quá ngắn thì log bỏ trường `actor` và cảnh báo một lần
 * (production cũng không dừng: log không được làm hỏng yêu cầu, và `next build` chạy ở NODE_ENV=production).
 */
function logKey(): string | undefined {
  try {
    const key = readLogHmacKey(process.env);
    if (key === undefined) warnOnce("LOG_HMAC_KEY chưa đặt: log không ghi định danh người dùng.");
    return key;
  } catch {
    warnOnce("LOG_HMAC_KEY không hợp lệ (ngắn hơn 32 ký tự): log không ghi định danh người dùng.");
    return undefined;
  }
}

function warnOnce(msg: string): void {
  if (warnedAboutKey || process.env.NODE_ENV !== "production") return;
  warnedAboutKey = true;
  console.warn(diagnosticJson({ service: "web", level: "warn", msg }, new Date()));
}

export function logHttp(
  request: Request,
  correlationId: string,
  status: number,
  start: number,
  operationId?: string,
  errorCode?: ErrorCode,
  error?: unknown,
): void {
  try {
    const userId = actors.get(request);
    const key = userId === undefined ? undefined : logKey();
    const line = observationJson(
      {
        service: "web",
        event: "http",
        correlationId,
        status,
        durationMs: performance.now() - start,
        operationId,
        errorCode,
        userId,
      },
      new Date(),
      (id) => (key === undefined ? undefined : pseudonymizeUserId(id, key)),
    );
    const level = observationLevel(status, errorCode);
    const output = error === undefined || status < 500 ? line : withError(line, error);
    if (level === "info") console.info(output);
    else if (level === "warn") console.warn(output);
    else console.error(output);
  } catch {
    // Ghi log không được làm hỏng response (nếu không 500 JSON thành trang lỗi mặc định của Next).
  }
}

/** Thêm tóm tắt lỗi (tên, mã, stack; không có thông điệp) vào dòng log của lỗi 5xx. */
function withError(line: string, error: unknown): string {
  return JSON.stringify({ ...(JSON.parse(line) as object), error: summarizeError(error) });
}

/**
 * Log chẩn đoán của Web (lỗi Redis, hook...): cùng định dạng JSON với Realtime và Worker. Lỗi chỉ ghi tên,
 * mã và stack; ID nghiệp vụ (`refs`) chỉ ghi dạng HMAC theo `LOG_HMAC_KEY`, thiếu khóa thì bỏ (T-082).
 */
export function logDiagnostic(
  msg: string,
  options: LogContext & { error?: unknown; level?: "warn" | "error" } = {},
): void {
  const { error, level = "error", ...context } = options;
  try {
    const line = diagnosticJson(
      { service: "web", level, msg, error, ...context },
      new Date(),
      context.refs === undefined ? undefined : logKey(),
    );
    if (level === "warn") console.warn(line);
    else console.error(line);
  } catch {
    // Ghi log không được làm hỏng yêu cầu.
  }
}
