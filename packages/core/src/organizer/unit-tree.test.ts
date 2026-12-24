import { describe, expect, it } from "vitest";

import { ApiError } from "../api/errors";
import {
  assertParentUnit,
  assertUnitScope,
  isUnitReviewOverdue,
  unitUniversity,
} from "./unit-tree";

const DUT = "dut";
const DUE = "due";
const approved = (unitType: string, universityId: string | null) => ({
  unitType,
  universityId,
  status: "APPROVED",
});

function errorCodeOf(run: () => void): string | null {
  try {
    run();
    return null;
  } catch (error) {
    if (error instanceof ApiError) return error.errorCode;
    throw error;
  }
}

describe("assertParentUnit (ADR-44, ADR-55)", () => {
  it.each([
    ["Liên chi Đoàn thuộc Đoàn trường", ["YOUTH_UNION_BRANCH", DUT], ["YOUTH_UNION", DUT]],
    ["Liên chi Hội thuộc Hội trường", ["STUDENT_ASSOC_BRANCH", DUT], ["STUDENT_ASSOCIATION", DUT]],
    ["CLB chọn Hội trường mình", ["CLUB", DUT], ["STUDENT_ASSOCIATION", DUT]],
    ["Đoàn trường thuộc Đoàn ĐHĐN", ["YOUTH_UNION", DUT], ["YOUTH_UNION", null]],
    ["Hội trường thuộc Hội ĐHĐN", ["STUDENT_ASSOCIATION", DUT], ["STUDENT_ASSOCIATION", null]],
    ["Đoàn Cơ quan thuộc Đoàn ĐHĐN", ["YOUTH_UNION", null], ["YOUTH_UNION", null]],
  ] as const)("cho phép: %s", (_name, unit, parent) => {
    const child = { unitType: unit[0], universityId: unit[1] };
    expect(errorCodeOf(() => assertParentUnit(child, approved(parent[0], parent[1])))).toBeNull();
  });

  it.each([
    ["CLB chọn Đoàn trường mình", ["CLUB", DUT], ["YOUTH_UNION", DUT]],
    ["CLB chọn Hội trường khác", ["CLUB", DUT], ["STUDENT_ASSOCIATION", DUE]],
    ["CLB chọn thẳng Hội ĐHĐN", ["CLUB", DUT], ["STUDENT_ASSOCIATION", null]],
    ["Liên chi Đoàn chọn Hội trường", ["YOUTH_UNION_BRANCH", DUT], ["STUDENT_ASSOCIATION", DUT]],
    ["Liên chi Đoàn chọn thẳng Đoàn ĐHĐN", ["YOUTH_UNION_BRANCH", DUT], ["YOUTH_UNION", null]],
    ["Liên chi Hội chọn Đoàn trường", ["STUDENT_ASSOC_BRANCH", DUT], ["YOUTH_UNION", DUT]],
    ["Liên chi Đoàn làm cấp trên", ["YOUTH_UNION_BRANCH", DUT], ["YOUTH_UNION_BRANCH", DUT]],
    ["Ban/Đơn vị tương đương làm cấp trên", ["YOUTH_UNION", DUT], ["EQUIVALENT_UNIT", null]],
    ["Ban/Đơn vị tương đương có cấp trên", ["EQUIVALENT_UNIT", null], ["YOUTH_UNION", null]],
    ["CLB làm cấp trên", ["CLUB", DUT], ["CLUB", DUT]],
    ["Đoàn trường thuộc Hội", ["YOUTH_UNION", DUT], ["STUDENT_ASSOCIATION", null]],
    ["Đoàn trường thuộc Đoàn trường khác", ["YOUTH_UNION", DUT], ["YOUTH_UNION", DUE]],
    ["Đoàn ĐHĐN thuộc Đoàn trường", ["YOUTH_UNION", null], ["YOUTH_UNION", DUT]],
    ["Khoa có cấp trên", ["FACULTY", DUT], ["YOUTH_UNION", DUT]],
  ] as const)("chặn: %s", (_name, unit, parent) => {
    const child = { unitType: unit[0], universityId: unit[1] };
    expect(errorCodeOf(() => assertParentUnit(child, approved(parent[0], parent[1])))).toBe(
      "VALIDATION_ERROR",
    );
  });

  it("chặn cấp trên chưa được duyệt", () => {
    const parent = { unitType: "STUDENT_ASSOCIATION", universityId: DUT, status: "PENDING" };
    expect(
      errorCodeOf(() => assertParentUnit({ unitType: "CLUB", universityId: DUT }, parent)),
    ).toBe("CONFLICT");
  });
});

describe("đơn vị cấp ĐHĐN", () => {
  it("chỉ Đoàn, Hội và Ban/Đơn vị tương đương được bỏ trống trường", () => {
    const run = (unitType: string) =>
      errorCodeOf(() => assertUnitScope({ unitType, universityId: null }));
    expect(["YOUTH_UNION", "STUDENT_ASSOCIATION", "EQUIVALENT_UNIT"].map(run)).toEqual(
      Array(3).fill(null),
    );
    expect(
      ["CLUB", "FACULTY", "UNIVERSITY", "YOUTH_UNION_BRANCH", "STUDENT_ASSOC_BRANCH"].map(run),
    ).toEqual(Array(5).fill("VALIDATION_ERROR"));
  });

  it("hiện Đại học Đà Nẵng khi không thuộc trường nào", () => {
    expect(unitUniversity(null)).toEqual({ id: null, code: "UDN", name: "Đại học Đà Nẵng" });
  });
});

describe("isUnitReviewOverdue", () => {
  it("đúng 7 ngày chưa quá hạn, thêm 1 mili giây là quá hạn", () => {
    const submittedAt = new Date("2026-12-01T00:00:00.000Z");
    expect(isUnitReviewOverdue(submittedAt, new Date("2026-12-08T00:00:00.000Z"))).toBe(false);
    expect(isUnitReviewOverdue(submittedAt, new Date("2026-12-08T00:00:00.001Z"))).toBe(true);
  });
});
