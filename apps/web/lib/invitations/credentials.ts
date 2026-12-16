import {
  deriveOrganizerInvitationToken,
  hashInvitationToken,
  type InvitationTokenKeyring,
} from "@ud-nexus/core";

export function createUuidV7(now: Date): string {
  const timestamp = now.getTime();
  if (!Number.isSafeInteger(timestamp) || timestamp < 0 || timestamp >= 2 ** 48) {
    throw new RangeError("UUIDv7 timestamp out of range");
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let remaining = BigInt(timestamp);
  for (let index = 5; index >= 0; index--) {
    bytes[index] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function createInvitationCredentials(
  invitationId: string,
  keyring: InvitationTokenKeyring,
): Promise<{ rawToken: string; tokenHash: string; keyVersion: string }> {
  const keyVersion = keyring.activeVersion;
  const key = keyring.keys.get(keyVersion);
  if (!key) throw new Error("Active invitation token key unavailable");
  const rawToken = await deriveOrganizerInvitationToken({ invitationId, keyVersion, key });
  return { rawToken, tokenHash: await hashInvitationToken(rawToken), keyVersion };
}
