import * as oidc from "openid-client";
import { z } from "zod";

import type { OidcClientConfig } from "./config";
import {
  OidcCheckFailedError,
  type OidcAuthorizationRequest,
  type OidcChecks,
  type OidcIdentity,
  type OidcProvider,
} from "./oidc-provider";

export const GOOGLE_ISSUER = "https://accounts.google.com";
/** Chỉ 3 scope không nhạy cảm đã khai trên màn hình đồng ý của Google (T-190). */
const SCOPES = "openid email profile";
const HTTP_TIMEOUT_SECONDS = 10;

/** Lỗi trả về từ thư viện mà nguyên nhân là callback không khớp lần đăng nhập đã bắt đầu. */
const CHECK_FAILURE_CODES = new Set([
  "OAUTH_JWT_CLAIM_COMPARISON_FAILED", // nonce, iss, aud không khớp
  "OAUTH_INVALID_RESPONSE", // state không khớp hoặc thiếu
]);

const idTokenClaimsSchema = z.object({
  sub: z.string().min(1).max(255),
  email: z.string().max(255).optional(),
  // Một số luồng của Google từng trả chuỗi "true"/"false".
  email_verified: z.union([z.boolean(), z.enum(["true", "false"])]).optional(),
  name: z.string().optional(),
});

export interface GoogleOidcOptions {
  /** Thay fetch trong test để giả lập máy chủ Google. */
  readonly fetch?: oidc.CustomFetch;
}

/**
 * Nhà cung cấp Google theo Authorization Code + PKCE (S256), state, nonce (ADR-13). Tài liệu discovery
 * được tải một lần mỗi tiến trình; tải lỗi thì lần sau thử lại.
 */
export function createGoogleOidcProvider(
  config: OidcClientConfig,
  options: GoogleOidcOptions = {},
): OidcProvider {
  let configuration: Promise<oidc.Configuration> | undefined;
  const getConfiguration = () => {
    configuration ??= oidc
      .discovery(new URL(GOOGLE_ISSUER), config.clientId, config.clientSecret, undefined, {
        timeout: HTTP_TIMEOUT_SECONDS,
        ...(options.fetch === undefined ? {} : { [oidc.customFetch]: options.fetch }),
      })
      .catch((error: unknown) => {
        configuration = undefined;
        throw error;
      });
    return configuration;
  };

  return {
    async createAuthorizationRequest(): Promise<OidcAuthorizationRequest> {
      const server = await getConfiguration();
      const checks: OidcChecks = {
        state: oidc.randomState(),
        nonce: oidc.randomNonce(),
        codeVerifier: oidc.randomPKCECodeVerifier(),
      };
      const url = oidc.buildAuthorizationUrl(server, {
        redirect_uri: config.redirectUri,
        scope: SCOPES,
        state: checks.state,
        nonce: checks.nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(checks.codeVerifier),
        code_challenge_method: "S256",
        // Cho người dùng chọn tài khoản thay vì tự đăng nhập bằng tài khoản Google đang mở.
        prompt: "select_account",
      });
      return { url, checks };
    },

    async completeAuthorization(
      callbackParams: URLSearchParams,
      checks: OidcChecks,
    ): Promise<OidcIdentity> {
      const server = await getConfiguration();
      const callbackUrl = new URL(config.redirectUri);
      callbackUrl.search = callbackParams.toString();
      const tokens = await oidc
        .authorizationCodeGrant(server, callbackUrl, {
          expectedState: checks.state,
          expectedNonce: checks.nonce,
          pkceCodeVerifier: checks.codeVerifier,
          idTokenExpected: true,
        })
        .catch((error: unknown) => {
          throw isCheckFailure(error)
            ? new OidcCheckFailedError("Callback OIDC không khớp lần đăng nhập", { cause: error })
            : error;
        });
      return toIdentity(tokens.claims());
    },
  };
}

function isCheckFailure(error: unknown): boolean {
  // invalid_grant: code đã dùng, hết hạn, hoặc code_verifier sai.
  if (error instanceof oidc.ResponseBodyError) return error.error === "invalid_grant";
  return error instanceof oidc.ClientError && CHECK_FAILURE_CODES.has(error.code ?? "");
}

function toIdentity(claims: unknown): OidcIdentity {
  const parsed = idTokenClaimsSchema.parse(claims);
  const email = parsed.email?.trim().toLowerCase();
  const name = parsed.name?.trim();
  return {
    subject: parsed.sub,
    email: email === undefined || email === "" ? null : email,
    // Thiếu claim thì coi như chưa xác minh.
    emailVerified: parsed.email_verified === true || parsed.email_verified === "true",
    name: name === undefined || name === "" ? null : name,
  };
}
