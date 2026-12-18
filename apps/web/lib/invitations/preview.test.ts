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
  competition: null,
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
    { ...valid, kind: "UNKNOWN" },
  ])("rejects invalid or out-of-scope invitations uniformly", async (invitation) => {
    findUnique.mockResolvedValueOnce(invitation);
    await expect(previewOrganizerInvitation(input)).rejects.toMatchObject({
      errorCode: "INVITATION_INVALID",
    });
  });

  it("previews a judge invite without exposing the invitee or inviter", async () => {
    findUnique.mockResolvedValueOnce({
      ...valid,
      kind: "JUDGE",
      organizerUnit: null,
      competition: { title: "Hackathon" },
    });
    const response = await previewOrganizerInvitation(input);
    expect(await response.json()).toEqual({
      kind: "JUDGE",
      targetName: "Hackathon",
      expiresAt: valid.expiresAt.toISOString(),
    });
  });
});
