// Dựng AuthDeps cho test: nhà cung cấp OIDC giả và CSDL tùy chọn.
import type { PrismaClient } from "@ud-nexus/db";

import type { AuthConfig } from "../config";
import type { AuthDeps } from "../handlers";
import type { OidcIdentity, OidcProvider } from "../oidc-provider";
import { oidcTransactionKey } from "../oidc-transaction";

export const TEST_ORIGIN = "http://localhost:3000";
export const TEST_NOW = new Date("2026-12-09T03:00:00.000Z");

export const TEST_CHECKS = {
  state: "s".repeat(43),
  nonce: "n".repeat(43),
  codeVerifier: "v".repeat(43),
} as const;

export const TEST_CONFIG: AuthConfig = {
  webOrigin: TEST_ORIGIN,
  secureCookies: false,
  google: { clientId: "id", clientSecret: "secret", redirectUri: `${TEST_ORIGIN}/cb` },
  isDevLoginEnabled: true,
};

/** Khóa ký cookie `ud_oidc` ứng với TEST_CONFIG. */
export const TEST_TRANSACTION_KEY = oidcTransactionKey("secret");

export interface FakeProviderControl {
  readonly provider: OidcProvider;
  /** Danh tính trả ở lần callback kế tiếp, hoặc lỗi để ném. */
  next: OidcIdentity | Error;
  readonly calls: URLSearchParams[];
}

export function createFakeProvider(identity: OidcIdentity): FakeProviderControl {
  const control: FakeProviderControl = {
    next: identity,
    calls: [],
    provider: {
      createAuthorizationRequest: () =>
        Promise.resolve({
          url: new URL("https://accounts.google.com/o/oauth2/v2/auth?state=fake"),
          checks: TEST_CHECKS,
        }),
      completeAuthorization: (params) => {
        control.calls.push(params);
        return control.next instanceof Error
          ? Promise.reject(control.next)
          : Promise.resolve(control.next);
      },
    },
  };
  return control;
}

const noDatabase = (): PrismaClient => {
  throw new Error("Test này không được chạm CSDL");
};

export function testDeps(overrides: Partial<AuthDeps> = {}): AuthDeps {
  return {
    config: () => TEST_CONFIG,
    prisma: noDatabase,
    provider: () => null,
    now: () => TEST_NOW,
    ...overrides,
  };
}
