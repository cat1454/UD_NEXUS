import { describe, expect, it } from "vitest";

import {
  assertOrganizerResubmission,
  createOrganizerUnitSchema,
  updateOrganizerUnitSchema,
} from "./unit";

const valid = {
  name: " Đơn vị ",
  unitType: "CLUB",
  universityId: "018f0000-0000-7000-8000-000000000000",
  parentUnitId: "018f0000-0000-7000-8000-000000000001",
  contactName: " Đại diện ",
  contactEmail: " PERSON@example.com ",
  evidenceUrl: "https://example.com/evidence",
};

describe("organizer unit validation", () => {
  it("requires NEEDS_INFO and valid stored or replacement evidence", () => {
    for (const state of ["PENDING", "APPROVED", "REJECTED"]) {
      expect(() => assertOrganizerResubmission(state, valid.evidenceUrl)).toThrow();
    }
    expect(() => assertOrganizerResubmission("NEEDS_INFO", null)).toThrow();
    expect(() => assertOrganizerResubmission("NEEDS_INFO", valid.evidenceUrl)).not.toThrow();
  });
  it("normalizes a valid application", () => {
    expect(createOrganizerUnitSchema.parse(valid)).toMatchObject({
      name: "Đơn vị",
      contactEmail: "person@example.com",
    });
  });

  it.each([undefined, null, "", "invalid", "ftp://example.com/file"])(
    "rejects invalid evidence %s",
    (evidenceUrl) => {
      expect(createOrganizerUnitSchema.safeParse({ ...valid, evidenceUrl }).success).toBe(false);
    },
  );

  it("bắt buộc chọn đơn vị quản lý trực tiếp", () => {
    for (const parentUnitId of [undefined, null, ""]) {
      const result = createOrganizerUnitSchema.safeParse({ ...valid, parentUnitId });
      expect(result.error?.issues).toMatchObject([
        { path: ["parentUnitId"], message: "Chọn đơn vị quản lý trực tiếp." },
      ]);
    }
    expect(updateOrganizerUnitSchema.safeParse({ parentUnitId: null }).success).toBe(false);
  });

  it.each(["FACULTY", "UNIVERSITY", "EQUIVALENT_UNIT"])("không tự đăng ký loại %s", (unitType) => {
    expect(createOrganizerUnitSchema.safeParse({ ...valid, unitType }).success).toBe(false);
  });

  it("accepts HTTP and rejects empty, null and unlisted updates", () => {
    expect(
      createOrganizerUnitSchema.safeParse({ ...valid, evidenceUrl: "http://example.com" }).success,
    ).toBe(true);
    expect(updateOrganizerUnitSchema.safeParse({}).success).toBe(false);
    expect(updateOrganizerUnitSchema.safeParse({ evidenceUrl: null }).success).toBe(false);
    expect(updateOrganizerUnitSchema.safeParse({ status: "APPROVED" }).success).toBe(false);
    expect(updateOrganizerUnitSchema.safeParse({ name: "Mới" }).success).toBe(true);
  });
});
