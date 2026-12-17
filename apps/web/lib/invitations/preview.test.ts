import { describe, expect, it, vi } from "vitest";
import { previewOrganizerInvitation } from "./preview";

const findUnique = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ getPrisma: () => ({ invitation: { findUnique } }) }));
const input = {
  params: { token: "x".repeat(43) },
  request: new Request("http://localhost"),
  query: undefined,
  body: undefined,
  headers: undefined,
  correlationId: "test",
};
const valid = {
  kind: "ORGANIZER_MEMBER",
  status: "PENDING",
  revokedAt: null,
  expiresAt: new Date("2099-01-01"),
  organizerUnit: { name: "BTC" },
};
describe("API-166 organizer invitation preview", () => {
  it("returns only public fields", async () => {
    findUnique.mockResolvedValueOnce(valid);
    expect(await (await previewOrganizerInvitation(input)).json()).toEqual({
      kind: "ORGANIZER_MEMBER",
      targetName: "BTC",
      expiresAt: valid.expiresAt.toISOString(),
    });
  });
  it.each([
    null,
    { ...valid, status: "ACCEPTED" },
    { ...valid, expiresAt: new Date(0) },
    { ...valid, kind: "JUDGE" },
  ])("rejects invalid or out-of-scope invitations uniformly", async (invitation) => {
    findUnique.mockResolvedValueOnce(invitation);
    await expect(previewOrganizerInvitation(input)).rejects.toMatchObject({
      errorCode: "INVITATION_INVALID",
    });
  });
});
