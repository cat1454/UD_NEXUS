import { ConfigError, readOrigin } from "@ud-nexus/core";

import { oidcCallbackPath, type OidcProviderName } from "./oidc-provider";

type Env = Readonly<Record<string, string | undefined>>;

const DEV_WEB_ORIGIN = "http://localhost:3000";
/** Máy chủ mà DEV_LOGIN_ENABLED được phép bật đăng nhập giả lập khi NODE_ENV=production. */
export const LOCAL_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

export interface OidcClientConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Phải trùng Authorized redirect URI đã khai trên Google Cloud (docs/project/05-trien-khai.md). */
  readonly redirectUri: string;
}

export interface AuthConfig {
  /** Origin công khai của web; dựng redirect URI và địa chỉ chuyển hướng sau đăng nhập. */
  readonly webOrigin: string;
  /** Cookie có cờ Secure khi web chạy HTTPS (staging, production). */
  readonly secureCookies: boolean;
  /** `null` khi chưa đặt client OAuth: máy cá nhân và CI dùng đăng nhập giả lập (T-014). */
  readonly google: OidcClientConfig | null;
  /**
   * Đăng nhập giả lập (T-014): chỉ khi WEB_ORIGIN là localhost, và ở NODE_ENV=production phải đặt thêm
   * DEV_LOGIN_ENABLED=true (CI, Docker Compose trên máy cá nhân). Từng request còn phải đến từ máy cục
   * bộ (`isLocalRequest` trong dev-login.ts).
   */
  readonly isDevLoginEnabled: boolean;
}

/** Đọc cấu hình đăng nhập từ biến môi trường. Thông báo lỗi không chứa giá trị bí mật. */
export function readAuthConfig(env: Env): AuthConfig {
  const webOrigin = readOrigin(env, "WEB_ORIGIN", DEV_WEB_ORIGIN);
  return {
    webOrigin,
    secureCookies: webOrigin.startsWith("https://"),
    google: readClient(env, "google", webOrigin),
    isDevLoginEnabled: readDevLoginEnabled(env, webOrigin),
  };
}

/**
 * Chỉ bật khi WEB_ORIGIN là localhost, nên staging và production (tên miền thật) không bao giờ bật được,
 * dù đặt nhầm biến. Ở NODE_ENV=production còn phải đặt rõ DEV_LOGIN_ENABLED=true.
 */
function readDevLoginEnabled(env: Env, webOrigin: string): boolean {
  if (!LOCAL_HOSTNAMES.has(new URL(webOrigin).hostname)) return false;
  return env.NODE_ENV !== "production" || env.DEV_LOGIN_ENABLED?.trim() === "true";
}

function readClient(env: Env, provider: OidcProviderName, webOrigin: string) {
  const clientId = env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  if (clientId === "" && clientSecret === "") return null;
  if (clientId === "" || clientSecret === "") {
    throw new ConfigError(
      "Chỉ đặt một trong hai biến GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET.",
      "Đặt đủ cả hai giá trị của cùng một OAuth client, hoặc để trống cả hai để dùng đăng nhập giả lập.",
    );
  }
  return { clientId, clientSecret, redirectUri: `${webOrigin}${oidcCallbackPath(provider)}` };
}
