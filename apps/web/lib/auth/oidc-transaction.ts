// Trạng thái một lần đăng nhập OIDC đang dở, giữ trong cookie HttpOnly ngắn hạn `ud_oidc` giữa API-01
// và API-02. Cookie chỉ trình duyệt đã bắt đầu đăng nhập mới có, nên kẻ tấn công không ép được nạn nhân
// hoàn tất callback của mình (chống login CSRF). Cookie ký HMAC-SHA256 bằng khóa phía máy chủ: kẻ tấn
// công cài được cookie vào trình duyệt nạn nhân (qua subdomain anh em) cũng không tự dựng được cookie
// hợp lệ chứa state của mình. returnTo vẫn được kiểm lại khi đọc.
import { createHmac, timingSafeEqual } from "node:crypto";

import { sanitizeReturnTo } from "@ud-nexus/core";
import { z } from "zod";

import { OIDC_PROVIDERS, type OidcChecks, type OidcProviderName } from "./oidc-provider";

export const OIDC_TRANSACTION_COOKIE = "ud_oidc";
/** Chỉ gửi kèm request tới API-01/API-02. */
export const OIDC_TRANSACTION_COOKIE_PATH = "/api/v1/auth/oidc";
/** Thời gian tối đa từ lúc bấm Đăng nhập tới lúc Google gọi lại. */
export const OIDC_TRANSACTION_TTL_SECONDS = 600;

export interface OidcTransaction extends OidcChecks {
  readonly provider: OidcProviderName;
  readonly returnTo: string;
  /** Thời điểm bắt đầu, mili giây Unix. */
  readonly startedAt: number;
}

const randomValue = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/);
const transactionSchema = z.object({
  provider: z.enum(OIDC_PROVIDERS),
  state: randomValue,
  nonce: randomValue,
  codeVerifier: randomValue,
  returnTo: z.string(),
  startedAt: z.number().int().nonnegative(),
});

const KEY_LABEL = "ud-nexus:oidc-transaction:v1";

/**
 * Khóa ký cookie, suy ra từ client secret của nhà cung cấp: không cần thêm biến môi trường, và
 * đổi client secret thì mọi lần đăng nhập đang dở (tối đa 10 phút) mất hiệu lực.
 */
export function oidcTransactionKey(clientSecret: string): Buffer {
  return createHmac("sha256", clientSecret).update(KEY_LABEL).digest();
}

function mac(payload: string, key: Buffer): Buffer {
  return createHmac("sha256", key).update(payload).digest();
}

/** `<payload base64url>.<HMAC base64url>`, chỉ gồm ký tự hợp lệ trong cookie. */
export function encodeOidcTransaction(transaction: OidcTransaction, key: Buffer): string {
  const payload = Buffer.from(JSON.stringify(transaction), "utf8").toString("base64url");
  return `${payload}.${mac(payload, key).toString("base64url")}`;
}

/** Giải mã cookie; `null` nếu thiếu, sai chữ ký, sai định dạng hoặc quá hạn. */
export function decodeOidcTransaction(
  value: string | undefined,
  now: Date,
  key: Buffer,
): OidcTransaction | null {
  const [payload, signature, extra] = (value ?? "").split(".");
  if (payload === undefined || payload === "" || signature === undefined || extra !== undefined) {
    return null;
  }
  const expected = mac(payload, key);
  const provided = Buffer.from(signature, "base64url");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;

  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const parsed = transactionSchema.safeParse(json);
  if (!parsed.success) return null;

  const ageMs = now.getTime() - parsed.data.startedAt;
  if (ageMs < 0 || ageMs > OIDC_TRANSACTION_TTL_SECONDS * 1000) return null;
  return { ...parsed.data, returnTo: sanitizeReturnTo(parsed.data.returnTo) };
}
