import { describe, expect, it } from "vitest";

import {
  adminUserVerificationFormSchema,
  createEmailDomainFormSchema,
  grantUnitSchema,
  updateEmailDomainFormSchema,
} from "./schemas";

describe("grantUnitSchema", () => {
  const valid = {
    name: " Ban Khoa học ",
    unitType: "EQUIVALENT_UNIT",
    universityId: null,
    leadName: "Nguyễn An",
    leadEmail: "AN@UDN.VN",
  };

  it("chuẩn hóa tên và email", () => {
    expect(grantUnitSchema.parse(valid)).toMatchObject({
      name: "Ban Khoa học",
      leadEmail: "an@udn.vn",
    });
  });

  it.each([
    ["name", " ", "Nhập tên đơn vị."],
    ["leadName", "", "Nhập họ tên người phụ trách."],
    ["leadEmail", "an@", "Nhập email hợp lệ."],
  ])("ô %s sai thì có lỗi tiếng Việt đúng ô", (field, value, message) => {
    const result = grantUnitSchema.safeParse({ ...valid, [field]: value });
    expect(result.error?.issues).toMatchObject([{ path: [field], message }]);
  });

  it("chỉ cấp Đoàn, Hội ĐHĐN và Ban/Đơn vị tương đương", () => {
    expect(grantUnitSchema.safeParse({ ...valid, unitType: "CLUB" }).success).toBe(false);
    const universityId = "018f0000-0000-7000-8000-000000000000";
    expect(grantUnitSchema.safeParse({ ...valid, universityId }).success).toBe(true);
    expect(
      grantUnitSchema.safeParse({ ...valid, unitType: "YOUTH_UNION", universityId }).success,
    ).toBe(false);
  });
});

describe("adminUserVerificationFormSchema", () => {
  it("chấp nhận VERIFY và REJECT khi có lý do hợp lệ", () => {
    expect(
      adminUserVerificationFormSchema.parse({
        decision: "VERIFY",
        reason: "Đã đối chiếu MSSV với danh sách sinh viên DUT.",
      }),
    ).toEqual({
      decision: "VERIFY",
      reason: "Đã đối chiếu MSSV với danh sách sinh viên DUT.",
    });
  });

  it("chặn REJECT khi thiếu lý do hoặc chứa ký tự NUL", () => {
    expect(
      adminUserVerificationFormSchema.safeParse({ decision: "REJECT", reason: "   " }).success,
    ).toBe(false);
    expect(
      adminUserVerificationFormSchema.safeParse({
        decision: "REJECT",
        reason: "Sai MSSV\u0000",
      }).success,
    ).toBe(false);
  });
});

describe("createEmailDomainFormSchema & updateEmailDomainFormSchema", () => {
  const validUniversityId = "0195c000-0000-7000-8000-000000000001";

  it("chấp nhận tên miền trường Microsoft kèm tenantId hoặc bỏ trống", () => {
    const parsed = createEmailDomainFormSchema.parse({
      domain: "SV1.DUT.UDN.VN",
      universityId: validUniversityId,
      accountType: "STUDENT",
      provider: "MICROSOFT",
      tenantId: "11111111-2222-3333-4444-555555555555",
    });
    expect(parsed.domain).toBe("sv1.dut.udn.vn");
  });

  it("chặn tên miền công cộng hoặc gán tenantId cho Google", () => {
    expect(
      createEmailDomainFormSchema.safeParse({
        domain: "gmail.com",
        universityId: validUniversityId,
        accountType: "STUDENT",
        provider: "GOOGLE",
      }).success,
    ).toBe(false);

    expect(
      updateEmailDomainFormSchema.safeParse({
        accountType: "STUDENT",
        provider: "GOOGLE",
        tenantId: "11111111-2222-3333-4444-555555555555",
        isActive: true,
      }).success,
    ).toBe(false);
  });
});
