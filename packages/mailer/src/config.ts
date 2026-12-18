// Đọc cấu hình SMTP từ biến môi trường (T-020, T-044). Local/CI dùng Mailpit; staging/prod
// chỉ đổi biến môi trường sang nhà cung cấp transactional email (không sửa code).
import { ConfigError, readPort } from "@ud-nexus/core";

export type EnvMap = Readonly<Record<string, string | undefined>>;

const DEFAULT_SMTP_PORT = 1025;

export interface SmtpAuthConfig {
  readonly user: string;
  readonly pass: string;
}

/** Ký DKIM ngay trong ứng dụng, dành cho SMTP không tự ký thư (nhà cung cấp transactional thường tự ký). */
export interface DkimConfig {
  readonly domainName: string;
  readonly keySelector: string;
  readonly privateKey: string;
}

export interface SmtpConfig {
  readonly host: string;
  readonly port: number;
  readonly from: string;
  readonly secure: boolean;
  readonly auth: SmtpAuthConfig | undefined;
  readonly dkim: DkimConfig | undefined;
}

/**
 * Đọc cấu hình SMTP dùng chung. Yêu cầu `SMTP_HOST`, `SMTP_PORT` (mặc định 1025) và `MAIL_FROM`.
 * `SMTP_USER`/`SMTP_PASS` và `SMTP_SECURE` là tùy chọn cho staging/production. Ba biến
 * `MAIL_DKIM_DOMAIN`, `MAIL_DKIM_SELECTOR`, `MAIL_DKIM_PRIVATE_KEY` (đủ cả ba hoặc bỏ trống cả ba) bật ký DKIM
 * trong ứng dụng; SPF và DMARC là bản ghi DNS của tên miền gửi, không có biến trong ứng dụng.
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
  const dkim = readDkim(env);

  return { host, port, from, secure, auth, dkim };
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

function readDkim(env: EnvMap): DkimConfig | undefined {
  const domainName = env.MAIL_DKIM_DOMAIN?.trim() ?? "";
  const keySelector = env.MAIL_DKIM_SELECTOR?.trim() ?? "";
  // Biến môi trường một dòng nên khóa PEM ghi xuống dòng dạng "\n".
  const privateKey = (env.MAIL_DKIM_PRIVATE_KEY ?? "").replaceAll("\\n", "\n").trim();
  if (domainName === "" && keySelector === "" && privateKey === "") return undefined;
  if (domainName === "" || keySelector === "" || privateKey === "") {
    throw new ConfigError(
      "Thiếu một trong ba biến MAIL_DKIM_DOMAIN, MAIL_DKIM_SELECTOR, MAIL_DKIM_PRIVATE_KEY.",
      "Đặt đủ cả ba biến để ký DKIM, hoặc bỏ trống cả ba khi nhà cung cấp SMTP tự ký thư.",
    );
  }
  return { domainName, keySelector, privateKey };
}
