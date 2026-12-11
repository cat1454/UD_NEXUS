// Đọc cấu hình SMTP từ biến môi trường (T-020, T-044). Local/CI dùng Mailpit; staging/prod
// chỉ đổi biến môi trường sang nhà cung cấp transactional email (không sửa code).
import { ConfigError, readPort } from "@ud-nexus/core";

export type EnvMap = Readonly<Record<string, string | undefined>>;

const DEFAULT_SMTP_PORT = 1025;

export interface SmtpAuthConfig {
  readonly user: string;
  readonly pass: string;
}

export interface SmtpConfig {
  readonly host: string;
  readonly port: number;
  readonly from: string;
  readonly secure: boolean;
  readonly auth: SmtpAuthConfig | undefined;
}

/**
 * Đọc cấu hình SMTP dùng chung. Yêu cầu `SMTP_HOST`, `SMTP_PORT` (mặc định 1025) và `MAIL_FROM`.
 * `SMTP_USER`/`SMTP_PASS` và `SMTP_SECURE` là tùy chọn cho staging/production.
 */
export function readSmtpConfig(env: EnvMap): SmtpConfig {
  const host = requireNonEmpty(
    env,
    "SMTP_HOST",
    'Đặt SMTP_HOST trong .env, ví dụ "localhost" (local) hoặc "mailpit" (Docker Compose).',
  );
  const port = readPort(env, "SMTP_PORT", DEFAULT_SMTP_PORT);
  const from = requireNonEmpty(
    env,
    "MAIL_FROM",
    'Đặt MAIL_FROM trong .env, ví dụ "UD_NEXUS <no-reply@ud-nexus.local>".',
  );
  const secure = readBooleanFlag(env, "SMTP_SECURE");
  const auth = readSmtpAuth(env);

  return { host, port, from, secure, auth };
}

function requireNonEmpty(env: EnvMap, name: string, hint: string): string {
  const value = env[name]?.trim() ?? "";
  if (value === "") {
    throw new ConfigError(`Thiếu ${name}.`, hint);
  }
  return value;
}

function readBooleanFlag(env: EnvMap, name: string): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === "" || raw === "false") return false;
  if (raw === "true") return true;
  throw new ConfigError(
    `${name}="${env[name]}" không hợp lệ.`,
    `Đặt ${name} là "true" hoặc "false" (hoặc bỏ trống để dùng "false").`,
  );
}

function readSmtpAuth(env: EnvMap): SmtpAuthConfig | undefined {
  const user = env.SMTP_USER?.trim() ?? "";
  const pass = env.SMTP_PASS?.trim() ?? "";
  if (user === "" && pass === "") return undefined;
  if (user === "" || pass === "") {
    throw new ConfigError(
      "Chỉ đặt một trong hai biến SMTP_USER và SMTP_PASS.",
      "Đặt đủ cả SMTP_USER và SMTP_PASS cho tài khoản SMTP, hoặc bỏ trống cả hai khi dùng Mailpit.",
    );
  }
  return { user, pass };
}
