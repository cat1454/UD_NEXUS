// Sinh mã mời Crockford Base32 bằng crypto.randomInt và token 128 bit + SHA-256 hash ở tầng server (U05, T-021).
// Tách riêng ở apps/web để không kéo node:crypto vào gói @ud-nexus/core.
import { createHash, randomBytes, randomInt } from "node:crypto";

import { TEAM_INVITE_TOKEN_BYTES, buildInviteCodeFromRandom } from "@ud-nexus/core";

export interface GeneratedTeamInvite {
  /** Mã 6 ký tự Crockford Base32 lưu ở teams.invite_code (CHAR(6)). */
  readonly rawCode: string;
  /** Token ngẫu nhiên 128 bit (base64url) chỉ trả một lần trong inviteLink, không bao giờ lưu CSDL. */
  readonly rawToken: string;
  /** Băm SHA-256 hex 64 ký tự lưu ở teams.invite_link_token_hash (CHAR(64)). */
  readonly tokenHash: string;
}

/** Sinh mã mời 6 ký tự Crockford Base32 bằng crypto.randomInt an toàn về mặt mật mã. */
export function generateTeamInviteCode(): string {
  return buildInviteCodeFromRandom((maxExclusive) => randomInt(0, maxExclusive));
}

/** Băm SHA-256 hex 64 ký tự cho raw token đường dẫn mời (không lưu token gốc). */
export function hashInviteLinkToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/** Sinh đồng thời mã mời 6 ký tự Crockford Base32 và cặp raw token 128 bit + SHA-256 hash. */
export function generateTeamInviteCredentials(): GeneratedTeamInvite {
  const rawCode = generateTeamInviteCode();
  const rawToken = randomBytes(TEAM_INVITE_TOKEN_BYTES).toString("base64url");
  const tokenHash = hashInviteLinkToken(rawToken);
  return { rawCode, rawToken, tokenHash };
}
