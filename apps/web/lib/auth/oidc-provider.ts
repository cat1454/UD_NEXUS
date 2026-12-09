// Hợp đồng chung cho nhà cung cấp OIDC (API-01, API-02). v1.0 chỉ có Google; giữ tham số provider
// để thêm Microsoft 365 sau v1.0 (ADR-13) mà không đổi route.

export const OIDC_PROVIDERS = ["google"] as const;
export type OidcProviderName = (typeof OIDC_PROVIDERS)[number];

export function oidcCallbackPath(provider: OidcProviderName): `/api/v1/auth/oidc/${string}` {
  return `/api/v1/auth/oidc/${provider}/callback`;
}

/** Giá trị ngẫu nhiên sinh khi bắt đầu đăng nhập và phải khớp khi nhận callback. */
export interface OidcChecks {
  readonly state: string;
  readonly nonce: string;
  /** PKCE code_verifier (RFC 7636); chỉ gửi code_challenge S256 cho nhà cung cấp. */
  readonly codeVerifier: string;
}

export interface OidcAuthorizationRequest {
  readonly url: URL;
  readonly checks: OidcChecks;
}

/** Danh tính lấy từ ID Token đã kiểm chữ ký nguồn, iss, aud, exp và nonce. */
export interface OidcIdentity {
  readonly subject: string;
  /** Email chữ thường; `null` nếu nhà cung cấp không trả. */
  readonly email: string | null;
  readonly emailVerified: boolean;
  readonly name: string | null;
}

export interface OidcProvider {
  createAuthorizationRequest(): Promise<OidcAuthorizationRequest>;
  /**
   * Đổi `code` lấy token và kiểm state, nonce, PKCE. `callbackParams` là query nhà cung cấp gửi tới
   * callback; redirect URI lấy từ cấu hình chứ không từ URL request (sau proxy có thể khác).
   */
  completeAuthorization(callbackParams: URLSearchParams, checks: OidcChecks): Promise<OidcIdentity>;
}

/**
 * Callback không khớp lần đăng nhập đã bắt đầu: sai state hoặc nonce, mã code đã dùng hoặc hết hạn,
 * sai PKCE. Route đổi thành 400 OIDC_STATE_MISMATCH.
 */
export class OidcCheckFailedError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "OidcCheckFailedError";
  }
}
