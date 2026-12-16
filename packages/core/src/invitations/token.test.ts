import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  deriveOrganizerInvitationToken,
  hashInvitationToken,
  readInvitationTokenKeyring,
} from "./token";

const invitationId = "019b1b7e-0000-7000-8000-000000000001";
const keyV1 = Uint8Array.from({ length: 32 }, (_, index) => index);
const keyV2 = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");

describe("organizer invitation token derivation", () => {
  it("derives stable URL-safe tokens bound to purpose, invitation ID, and key version", async () => {
    const first = await deriveOrganizerInvitationToken({
      invitationId,
      keyVersion: "v1",
      key: keyV1,
    });
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(
      await deriveOrganizerInvitationToken({
        invitationId,
        keyVersion: "v1",
        key: keyV1,
      }),
    ).toBe(first);
    expect(
      await deriveOrganizerInvitationToken({
        invitationId: "019b1b7e-0000-7000-8000-000000000002",
        keyVersion: "v1",
        key: keyV1,
      }),
    ).not.toBe(first);
    expect(
      await deriveOrganizerInvitationToken({
        invitationId,
        keyVersion: "v2",
        key: keyV2,
      }),
    ).not.toBe(first);
    expect(await hashInvitationToken(first)).toBe(createHash("sha256").update(first).digest("hex"));
  });

  it("loads active and retained rotation keys without exposing invalid values", () => {
    const keyring = readInvitationTokenKeyring({
      INVITATION_TOKEN_ACTIVE_KEY_VERSION: "v2",
      INVITATION_TOKEN_KEYS_JSON: JSON.stringify({ v1: encode(keyV1), v2: encode(keyV2) }),
    });
    expect(keyring?.activeVersion).toBe("v2");
    expect([...keyring!.keys.keys()]).toEqual(["v1", "v2"]);
    expect(() =>
      readInvitationTokenKeyring({
        INVITATION_TOKEN_ACTIVE_KEY_VERSION: "v3",
        INVITATION_TOKEN_KEYS_JSON: JSON.stringify({ v1: encode(keyV1) }),
      }),
    ).toThrow("Invalid invitation token key configuration");
    expect(() =>
      readInvitationTokenKeyring({
        INVITATION_TOKEN_ACTIVE_KEY_VERSION: "v1",
        INVITATION_TOKEN_KEYS_JSON: JSON.stringify({ v1: "too-short" }),
      }),
    ).toThrow("Invalid invitation token key configuration");
  });
});
