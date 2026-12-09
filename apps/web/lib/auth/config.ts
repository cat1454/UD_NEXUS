import { ConfigError, readOrigin } from "@ud-nexus/core";

import { oidcCallbackPath, type OidcProviderName } from "./oidc-provider";

type Env = Readonly<Record<string, string | undefined>>;

const DEV_WEB_ORIGIN = "http://localhost:3000";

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
}

/** Đọc cấu hình đăng nhập từ biến môi trường. Thông báo lỗi không chứa giá trị bí mật. */
export function readAuthConfig(env: Env): AuthConfig {
  const webOrigin = readOrigin(env, "WEB_ORIGIN", DEV_WEB_ORIGIN);
  return {
    webOrigin,
    secureCookies: webOrigin.startsWith("https://"),
    google: readClient(env, "google", webOrigin),
  };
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
