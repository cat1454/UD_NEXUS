import { NO_SCOPED_GRANTS } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";
import {
  assertCanInviteOrganizerMember,
  createOrganizerInvitationEndpoint,
} from "./create-contract";

const lead = {
  userId: "018f0000-0000-7000-8000-000000000001",
  systemRole: "STUDENT",
  grants: {
    ...NO_SCOPED_GRANTS,
    organizerUnits: [
      { organizerUnitId: "018f0000-0000-7000-8000-000000000010", role: "LEAD" as const },
    ],
  },
};
const collaborator = {
  ...lead,
  grants: {
    ...NO_SCOPED_GRANTS,
    organizerUnits: [
      { organizerUnitId: "018f0000-0000-7000-8000-000000000010", role: "COLLABORATOR" as const },
    ],
  },
};

describe("API-79 invitation contract and QT2 authorization", () => {
  it("validates normalized email and role, rejecting extra fields", () => {
    expect(
      createOrganizerInvitationEndpoint.body?.safeParse({
        email: "user@example.test",
        role: "LEAD",
      }).success,
    ).toBe(true);
    expect(
      createOrganizerInvitationEndpoint.body?.safeParse({
        email: "USER@example.test",
        role: "LEAD",
      }).success,
    ).toBe(false);
    expect(
      createOrganizerInvitationEndpoint.body?.safeParse({
        email: "user@example.test",
        role: "OWNER",
      }).success,
    ).toBe(false);
    expect(
      createOrganizerInvitationEndpoint.body?.safeParse({
        email: "user@example.test",
        role: "LEAD",
        status: "ACCEPTED",
      }).success,
    ).toBe(false);
  });

  it("allows only a LEAD in the exact approved unit", () => {
    expect(() =>
      assertCanInviteOrganizerMember(lead, "018f0000-0000-7000-8000-000000000010", "APPROVED"),
    ).not.toThrow();
    expect(() =>
      assertCanInviteOrganizerMember(
        collaborator,
        "018f0000-0000-7000-8000-000000000010",
        "APPROVED",
      ),
    ).toThrowError(expect.objectContaining({ errorCode: "FORBIDDEN" }));
    expect(() =>
      assertCanInviteOrganizerMember(lead, "018f0000-0000-7000-8000-000000000010", "PENDING"),
    ).toThrowError(expect.objectContaining({ errorCode: "UNIT_NOT_APPROVED" }));
    expect(() =>
      assertCanInviteOrganizerMember(lead, "018f0000-0000-7000-8000-000000000011", "APPROVED"),
    ).toThrowError(expect.objectContaining({ errorCode: "NOT_FOUND" }));
  });
});
