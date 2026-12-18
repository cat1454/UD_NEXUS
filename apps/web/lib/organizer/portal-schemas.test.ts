import { describe, expect, it } from "vitest";
import {
  createOrganizerUnitSchema,
  invitationTokenSchema,
  inviteOrganizerMemberSchema,
  updateOrganizerMemberRoleSchema,
  updateOrganizerUnitSchema,
} from "./portal-schemas";

describe("organizer portal client schemas", () => {
  it("validates createOrganizerUnitSchema identically to server", () => {
    const valid = {
      universityId: "11111111-1111-4111-8111-111111111111",
      name: "CLB Tin hoc DUT",
      unitType: "CLUB",
      contactName: "Nguyen Van A",
      contactEmail: "btc@dut.udn.vn",
      evidenceUrl: "https://dut.udn.vn/evidence.pdf",
    };
    expect(createOrganizerUnitSchema.safeParse(valid).success).toBe(true);
    expect(
      createOrganizerUnitSchema.safeParse({ ...valid, evidenceUrl: "ftp://invalid.com" }).success,
    ).toBe(false);
    expect(
      updateOrganizerUnitSchema.safeParse({ name: "Updated Name" }).success,
    ).toBe(true);
  });

  it("validates inviteOrganizerMemberSchema and updateOrganizerMemberRoleSchema", () => {
    expect(
      inviteOrganizerMemberSchema.safeParse({
        email: "member@udn.vn",
        role: "COLLABORATOR",
      }).success,
    ).toBe(true);
    expect(
      inviteOrganizerMemberSchema.safeParse({
        email: "not-an-email",
        role: "LEAD",
      }).success,
    ).toBe(false);
    expect(updateOrganizerMemberRoleSchema.safeParse({ role: "LEAD" }).success).toBe(true);
    expect(
      updateOrganizerMemberRoleSchema.safeParse({ role: "LEAD", extra: 1 }).success,
    ).toBe(false);
  });

  it("validates invitationTokenSchema", () => {
    const validToken = "a".repeat(43);
    expect(invitationTokenSchema.safeParse(validToken).success).toBe(true);
    expect(invitationTokenSchema.safeParse("short").success).toBe(false);
    expect(invitationTokenSchema.safeParse(`${"a".repeat(42)}!`).success).toBe(false);
  });
});
