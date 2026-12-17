import { createJsonLogger, type LogContext } from "@ud-nexus/core";

/**
 * Ghi log tối thiểu; mặc định là console JSON, test truyền bản thu lại để kiểm tra. ID nghiệp vụ truyền qua
 * `context.refs`, không nối vào thông điệp: logger chỉ ghi dạng HMAC theo `LOG_HMAC_KEY` (T-082, QT12).
 */
export interface Logger {
  info(message: string, context?: LogContext): void;
  warn?(message: string, context?: LogContext): void;
  error(message: string, error?: unknown, context?: LogContext): void;
}

let refKey: string | undefined;

/** Nạp khóa HMAC cho ID tham chiếu sau khi đọc cấu hình; chưa nạp thì log bỏ `refs`. */
export function setLogRefKey(key: string | undefined): void {
  refKey = key;
}

export const consoleLogger: Logger & { warn(message: string, context?: LogContext): void } =
  createJsonLogger("worker", console, undefined, () => refKey);
