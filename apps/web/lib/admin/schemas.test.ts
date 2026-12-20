import { describe, expect, it } from "vitest";

import {
  adminUnitReviewFormSchema,
  adminUserVerificationFormSchema,
  createEmailDomainFormSchema,
  updateEmailDomainFormSchema,
} from "./schemas";

describe("adminUnitReviewFormSchema", () => {
  it("chấp nhận phê duyệt và từ chối khi có lý do hợp lệ", () => {
    expect(
      adminUnitReviewFormSchema.parse({
        decision: "APPROVE",
        reason: "Đủ minh chứng thành lập CLB trực thuộc trường.",
      }),
    ).toEqual({
      decision: "APPROVE",
      reason: "Đủ minh chứng thành lập CLB trực thuộc trường.",
    });

    expect(
      adminUnitReviewFormSchema.parse({
        decision: "REJECT",
        reason: "  Thiếu quyết định công nhận từ Đoàn trường.  ",
      }),
    ).toEqual({
      decision: "REJECT",
      reason: "Thiếu quyết định công nhận từ Đoàn trường.",
    });
  });

  it("từ chối mọi quyết định nếu thiếu lý do hoặc chỉ có khoảng trắng", () => {
    expect(adminUnitReviewFormSchema.safeParse({ decision: "REJECT", reason: "" }).success).toBe(
      false,
    );
    expect(
      adminUnitReviewFormSchema.safeParse({ decision: "NEEDS_INFO", reason: "   " }).success,
    ).toBe(false);
    expect(adminUnitReviewFormSchema.safeParse({ decision: "APPROVE", reason: "" }).success).toBe(
      false,
    );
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
