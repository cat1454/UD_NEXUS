import { describe, expect, it } from "vitest";

import { schoolEmailAudience, shouldGrantStaffOnVerification } from "./staff-access";

describe("schoolEmailAudience", () => {
  it("phân biệt email cán bộ, email sinh viên và tên miền dùng chung", () => {
    expect(schoolEmailAudience({ accountType: "STAFF", universityHasStaffDomain: true })).toBe(
      "STAFF",
    );
    expect(schoolEmailAudience({ accountType: "STUDENT", universityHasStaffDomain: true })).toBe(
      "STUDENT",
    );
    expect(schoolEmailAudience({ accountType: "STUDENT", universityHasStaffDomain: false })).toBe(
      "SHARED",
    );
  });
});

describe("shouldGrantStaffOnVerification", () => {
  const base = { accountType: "STAFF", systemRole: "STUDENT", hasStudentWork: false };

  it("cấp khi email cán bộ và tài khoản chưa có việc của sinh viên", () => {
    expect(shouldGrantStaffOnVerification(base)).toBe(true);
  });

  it.each([
    ["email sinh viên hoặc dùng chung", { accountType: "STUDENT" }],
    ["đang có đội hoặc đề tài", { hasStudentWork: true }],
    ["Quản trị viên giữ nguyên vai trò", { systemRole: "ADMIN" }],
    ["đã là cán bộ", { systemRole: "STAFF" }],
  ])("không đổi vai trò: %s", (_name, override) => {
    expect(shouldGrantStaffOnVerification({ ...base, ...override })).toBe(false);
  });
});
