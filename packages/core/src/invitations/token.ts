export const ORGANIZER_INVITATION_PURPOSE = "ORGANIZER_MEMBER" as const;

export interface InvitationTokenKeyring {
  readonly activeVersion: string;
  readonly keys: ReadonlyMap<string, Uint8Array>;
}

export interface InvitationTokenKeyringEnv extends Readonly<Record<string, string | undefined>> {
  readonly INVITATION_TOKEN_ACTIVE_KEY_VERSION?: string;
  readonly INVITATION_TOKEN_KEYS_JSON?: string;
}

export function readInvitationTokenKeyring(
  env: InvitationTokenKeyringEnv,
): InvitationTokenKeyring | null {
  const activeVersion = env["INVITATION_TOKEN_ACTIVE_KEY_VERSION"]?.trim() ?? "";
  const rawKeys = env["INVITATION_TOKEN_KEYS_JSON"]?.trim() ?? "";
  if (activeVersion === "" && rawKeys === "") return null;
  if (!isKeyVersion(activeVersion) || rawKeys === "") {
    throw new Error("Invalid invitation token key configuration");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawKeys) as unknown;
  } catch {
    throw new Error("Invalid invitation token key configuration");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Invalid invitation token key configuration");
  }

  const keys = new Map<string, Uint8Array>();
  for (const [version, encoded] of Object.entries(parsed)) {
    if (!isKeyVersion(version) || typeof encoded !== "string") {
      throw new Error("Invalid invitation token key configuration");
    }
    const key = decodeBase64Url(encoded);
    if (key === null || key.byteLength < 32) {
      throw new Error("Invalid invitation token key configuration");
    }
    keys.set(version, key);
  }
  if (!keys.has(activeVersion)) throw new Error("Invalid invitation token key configuration");
  return { activeVersion, keys };
}

export async function deriveOrganizerInvitationToken(input: {
  readonly invitationId: string;
  readonly keyVersion: string;
  readonly key: Uint8Array;
}): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    input.key.slice().buffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const message = [
    "ud-nexus",
    "invitation-token",
    "v1",
    ORGANIZER_INVITATION_PURPOSE,
    input.invitationId.toLowerCase(),
    input.keyVersion,
  ].join("\0");
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return encodeBase64Url(new Uint8Array(signature));
}

export async function hashInvitationToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function isKeyVersion(value: string): boolean {
  return /^[A-Za-z0-9_-]{1,32}$/.test(value);
}

function decodeBase64Url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return encodeBase64Url(bytes) === value ? bytes : null;
  } catch {
    return null;
  }
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}
