// Máy chủ Google OIDC giả lập cho test: discovery, JWKS và token endpoint ký ID Token RS256 thật.
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";

import type { CustomFetch } from "openid-client";

import { GOOGLE_ISSUER } from "../oidc-google";

export const FAKE_CLIENT = {
  clientId: "test-client.apps.googleusercontent.com",
  clientSecret: "test-secret",
  redirectUri: "http://localhost:3000/api/v1/auth/oidc/google/callback",
} as const;

const KEY_ID = "test-key";
const AUTHORIZATION_ENDPOINT = `${GOOGLE_ISSUER}/o/oauth2/v2/auth`;
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const JWKS_URI = "https://www.googleapis.com/oauth2/v3/certs";

export interface FakeIdTokenClaims {
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  nonce?: string;
  aud?: string;
}

export interface FakeTokenRequest {
  readonly code: string | null;
  readonly codeVerifier: string | null;
  readonly redirectUri: string | null;
}

export interface FakeGoogle {
  readonly fetch: CustomFetch;
  /** Claims của ID Token trả ở lần đổi code kế tiếp; `nonce` mặc định lấy từ `expectNonce`. */
  setClaims(claims: FakeIdTokenClaims): void;
  /** Trả lỗi OAuth thay vì token ở lần đổi code kế tiếp. */
  failNextToken(status: number, error: string): void;
  expectNonce(nonce: string): void;
  readonly tokenRequests: readonly FakeTokenRequest[];
}

export function createFakeGoogle(): FakeGoogle {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const tokenRequests: FakeTokenRequest[] = [];
  let claims: FakeIdTokenClaims = {};
  let nonce: string | undefined;
  let failure: { status: number; error: string } | undefined;

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  const respond = (url: string, options: Parameters<CustomFetch>[1]): Response => {
    const target = url.toString();
    if (target === `${GOOGLE_ISSUER}/.well-known/openid-configuration`) {
      return json({
        issuer: GOOGLE_ISSUER,
        authorization_endpoint: AUTHORIZATION_ENDPOINT,
        token_endpoint: TOKEN_ENDPOINT,
        jwks_uri: JWKS_URI,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        code_challenge_methods_supported: ["S256", "plain"],
      });
    }
    if (target === JWKS_URI) {
      return json({
        keys: [{ ...publicKey.export({ format: "jwk" }), kid: KEY_ID, alg: "RS256", use: "sig" }],
      });
    }
    if (target === TOKEN_ENDPOINT) {
      const body = new URLSearchParams(
        options.body instanceof URLSearchParams || typeof options.body === "string"
          ? options.body
          : undefined,
      );
      tokenRequests.push({
        code: body.get("code"),
        codeVerifier: body.get("code_verifier"),
        redirectUri: body.get("redirect_uri"),
      });
      if (failure !== undefined) {
        const { status, error } = failure;
        failure = undefined;
        return json({ error }, status);
      }
      return json({
        access_token: "access-token",
        token_type: "Bearer",
        expires_in: 3600,
        scope: "openid email profile",
        id_token: signIdToken(privateKey, { nonce, ...claims }),
      });
    }
    return new Response("not found", { status: 404 });
  };

  return {
    tokenRequests,
    setClaims: (next) => {
      claims = next;
    },
    failNextToken: (status, error) => {
      failure = { status, error };
    },
    expectNonce: (value) => {
      nonce = value;
    },
    fetch: (url, options) => Promise.resolve(respond(url, options)),
  };
}

function signIdToken(privateKey: KeyObject, claims: FakeIdTokenClaims): string {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT", kid: KEY_ID };
  const payload = {
    iss: GOOGLE_ISSUER,
    aud: FAKE_CLIENT.clientId,
    sub: "google-sub-1",
    iat: now,
    exp: now + 3600,
    ...claims,
  };
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = `${encode(header)}.${encode(payload)}`;
  return `${input}.${sign("sha256", Buffer.from(input), privateKey).toString("base64url")}`;
}

/** code_challenge S256 tương ứng với code_verifier (RFC 7636). */
export function s256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}
