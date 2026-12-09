import { describe, expect, it } from "vitest";

import {
  decideEmailDomainUpdateAction,
  emailDomainNameSchema,
  hasEmailDomainSnapshotChanged,
  isEmailDomainActiveForGoogleOidc,
  isEmailDomainActiveForOtp,
  isPublicConsumerEmailDomain,
  isValidEmailDomainSyntax,
  normalizeEmailDomain,
  normalizeTenantId,
  tenantIdSchema,
  toEmailDomainAuditSnapshot,
} from "./email-domain";

describe("normalizeEmailDomain & emailDomainNameSchema (A02, QT1, ADR-22)", () => {
  it.each([
    ["sv1.dut.udn.vn", "sv1.dut.udn.vn"],
    ["  SV1.DUT.UDN.VN  ", "sv1.dut.udn.vn"],
    ["@sv1.dut.udn.vn", "sv1.dut.udn.vn"],
    ["  @VKU.UDN.VN ", "vku.udn.vn"],
    ["sv.kontum.udn.vn", "sv.kontum.udn.vn"],
    ["due.edu.vn", "due.edu.vn"],
  ])("chuẩn hóa và chấp nhận tên miền trường hợp lệ %s -> %s", (raw, expected) => {
    expect(normalizeEmailDomain(raw)).toBe(expected);
    expect(emailDomainNameSchema.parse(raw)).toBe(expected);
  });

  it.each([
    ["chuỗi rỗng", "   "],
    ["địa chỉ email đầy đủ", "sv.a@sv1.dut.udn.vn"],
    ["hai dấu @", "@@sv1.dut.udn.vn"],
    ["nhãn đơn không có TLD", "localhost"],
    ["địa chỉ IPv4", "127.0.0.1"],
    ["có giao thức URL", "https://dut.udn.vn"],
    ["có đường dẫn", "dut.udn.vn/login"],
    ["nhãn bắt đầu bằng gạch ngang", "-dut.udn.vn"],
    ["nhãn kết thúc bằng gạch ngang", "dut-.udn.vn"],
    ["dấu chấm liên tiếp", "sv1..dut.udn.vn"],
    ["TLD chỉ có 1 ký tự", "dut.a"],
  ])("từ chối cú pháp tên miền không hợp lệ (%s: %s)", (_label, invalid) => {
    expect(emailDomainNameSchema.safeParse(invalid).success).toBe(false);
  });

  it("isValidEmailDomainSyntax yêu cầu chuỗi đã viết thường và tối đa 253 ký tự", () => {
    expect(isValidEmailDomainSyntax("SV1.DUT.UDN.VN")).toBe(false);
    const label63 = "a".repeat(63);
    const tooLong = `${label63}.${label63}.${label63}.${label63}.vn`;
    expect(tooLong.length).toBeGreaterThan(253);
    expect(isValidEmailDomainSyntax(tooLong)).toBe(false);
    expect(emailDomainNameSchema.safeParse(tooLong).success).toBe(false);
  });

  it.each([
    "gmail.com",
    "GMAIL.COM",
    "@gmail.com",
    "sub.gmail.com",
    "outlook.com",
    "hotmail.com",
    "yahoo.com",
    "edu.vn",
    "gov.vn",
    "com.vn",
  ])(
    "chặn tên miền hộp thư công cộng hoặc đuôi cấp 2 dùng chung %s để không cấp nhầm DOMAIN_VERIFIED (ADR-22)",
    (publicDomain) => {
      const normalized = normalizeEmailDomain(publicDomain);
      expect(isPublicConsumerEmailDomain(normalized)).toBe(true);
      const parsed = emailDomainNameSchema.safeParse(publicDomain);
      expect(parsed.success).toBe(false);
    },
  );
});

describe("normalizeTenantId & tenantIdSchema (dự phòng OIDC Microsoft 365 sau v1.0)", () => {
  it("chấp nhận UUID tenant Entra ID, tên miền tenant hoặc xóa về null", () => {
    expect(tenantIdSchema.parse("  11111111-2222-3333-4444-555555555555  ")).toBe(
      "11111111-2222-3333-4444-555555555555",
    );
    expect(tenantIdSchema.parse("dutudn.onmicrosoft.com")).toBe("dutudn.onmicrosoft.com");
    expect(tenantIdSchema.parse("   ")).toBeNull();
    expect(tenantIdSchema.parse(null)).toBeNull();
    expect(normalizeTenantId(undefined)).toBeNull();
  });

  it("từ chối tenantId quá 64 ký tự hoặc chứa khoảng trắng/ký tự điều khiển", () => {
    expect(tenantIdSchema.safeParse("a".repeat(65)).success).toBe(false);
    expect(tenantIdSchema.safeParse("tenant co khoang trang").success).toBe(false);
    expect(tenantIdSchema.safeParse("tenant/khong-hop-le").success).toBe(false);
  });
});

describe("quy tắc hiệu lực tên miền theo QT1 và ADR-15", () => {
  it("Google OIDC ở v1.0 chỉ tự cấp huy hiệu cho tên miền GOOGLE đang kích hoạt của trường đang mở", () => {
    expect(
      isEmailDomainActiveForGoogleOidc({
        provider: "GOOGLE",
        isActive: true,
        universityIsActive: true,
      }),
    ).toBe(true);
    expect(
      isEmailDomainActiveForGoogleOidc({
        provider: "MICROSOFT",
        isActive: true,
        universityIsActive: true,
      }),
    ).toBe(false);
    expect(
      isEmailDomainActiveForGoogleOidc({
        provider: "GOOGLE",
        isActive: false,
        universityIsActive: true,
      }),
    ).toBe(false);
    expect(
      isEmailDomainActiveForGoogleOidc({
        provider: "GOOGLE",
        isActive: true,
        universityIsActive: false,
      }),
    ).toBe(false);
  });

  it("OTP 6 số email trường chấp nhận cả tên miền GOOGLE lẫn MICROSOFT khi đang kích hoạt (ADR-15)", () => {
    expect(
      isEmailDomainActiveForOtp({
        provider: "GOOGLE",
        isActive: true,
        universityIsActive: true,
      }),
    ).toBe(true);
    expect(
      isEmailDomainActiveForOtp({
        provider: "MICROSOFT",
        isActive: true,
        universityIsActive: true,
      }),
    ).toBe(true);
    expect(
      isEmailDomainActiveForOtp({
        provider: "MICROSOFT",
        isActive: false,
        universityIsActive: true,
      }),
    ).toBe(false);
    expect(
      isEmailDomainActiveForOtp({
        provider: "GOOGLE",
        isActive: true,
        universityIsActive: false,
      }),
    ).toBe(false);
  });
});

describe("bản chụp kiểm toán tối thiểu hóa dữ liệu (QT12, Q5)", () => {
  it("chỉ giữ ID trường và trạng thái cấu hình tên miền, phân biệt cập nhật và vô hiệu hóa", () => {
    const extra = {
      universityId: "0193a8f0-0000-7000-8000-000000000001",
      domain: "sv1.dut.udn.vn",
      accountType: "STUDENT" as const,
      provider: "MICROSOFT" as const,
      tenantId: "dut-tenant-id",
      isActive: true,
      updatedByEmail: "admin@udn.vn",
    };
    const snapshot = toEmailDomainAuditSnapshot(extra);

    expect(snapshot).toEqual({
      universityId: "0193a8f0-0000-7000-8000-000000000001",
      domain: "sv1.dut.udn.vn",
      accountType: "STUDENT",
      provider: "MICROSOFT",
      tenantId: "dut-tenant-id",
      isActive: true,
    });
    expect(snapshot).not.toHaveProperty("updatedByEmail");

    expect(decideEmailDomainUpdateAction({ isActive: true }, { isActive: false })).toBe(
      "EMAIL_DOMAIN_DEACTIVATED",
    );
    expect(decideEmailDomainUpdateAction({ isActive: false }, { isActive: true })).toBe(
      "EMAIL_DOMAIN_UPDATED",
    );
    expect(decideEmailDomainUpdateAction({ isActive: true }, { isActive: true })).toBe(
      "EMAIL_DOMAIN_UPDATED",
    );
    expect(hasEmailDomainSnapshotChanged(snapshot, { ...snapshot })).toBe(false);
    expect(hasEmailDomainSnapshotChanged(snapshot, { ...snapshot, isActive: false })).toBe(true);
  });
});
