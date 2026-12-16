import { readInvitationTokenKeyring } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";
import { createInvitationCredentials, createUuidV7 } from "./credentials";

const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)))
  .replaceAll("+", "-")
  .replaceAll("/", "_")
  .replace(/=+$/u, "");
const keyring = readInvitationTokenKeyring({
  INVITATION_TOKEN_ACTIVE_KEY_VERSION: "v1",
  INVITATION_TOKEN_KEYS_JSON: JSON.stringify({ v1: key }),
})!;

describe("invitation credentials", () => {
  it("creates a UUIDv7 whose timestamp identifies the supplied creation time", () => {
    const uuid = createUuidV7(new Date("2026-12-15T12:00:00.000Z"));
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(uuid.replaceAll("-", "").slice(0, 12)).toBe("01a27992e600");
  });

  it("derives the same versioned token and SHA-256 hash for outbox retries", async () => {
    const invitationId = createUuidV7(new Date("2026-12-15T12:00:00.000Z"));
    const first = await createInvitationCredentials(invitationId, keyring);
    const retry = await createInvitationCredentials(invitationId, keyring);
    expect(first).toEqual(retry);
    expect(first.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(first.tokenHash).not.toBe(first.rawToken);
    expect(first.keyVersion).toBe("v1");
  });
});
