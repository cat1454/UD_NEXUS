import { getPrisma } from "@/lib/db";

import { readAuthConfig, type AuthConfig } from "./config";
import type { AuthDeps } from "./handlers";
import { createGoogleOidcProvider } from "./oidc-google";
import type { OidcProvider, OidcProviderName } from "./oidc-provider";

let cachedConfig: AuthConfig | undefined;
let googleProvider: OidcProvider | null | undefined;

// Đọc cấu hình lúc có request đầu tiên (không phải lúc build) và giữ cho cả tiến trình: discovery của
// Google chỉ tải một lần.
function config(): AuthConfig {
  cachedConfig ??= readAuthConfig(process.env);
  return cachedConfig;
}

function provider(name: OidcProviderName): OidcProvider | null {
  switch (name) {
    case "google": {
      if (googleProvider === undefined) {
        const client = config().google;
        googleProvider = client === null ? null : createGoogleOidcProvider(client);
      }
      return googleProvider;
    }
  }
}

export const defaultAuthDeps: AuthDeps = {
  config,
  prisma: getPrisma,
  provider,
  now: () => new Date(),
};
