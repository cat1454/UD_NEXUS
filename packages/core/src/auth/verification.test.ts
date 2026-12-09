import { describe, expect, it } from "vitest";

import { decideOidcVerification, emailDomainOf, type OidcVerificationInput } from "./verification";

const UNIVERSITY_ID = "0193a000-0000-7000-8000-000000000001";
const OTHER_UNIVERSITY_ID = "0193a000-0000-7000-8000-000000000002";

function input(overrides: Partial<OidcVerificationInput> = {}): OidcVerificationInput {
  return {
    email: "sv.a@vku.udn.vn",
    emailVerified: true,
    domainMatch: { universityId: UNIVERSITY_ID },
    current: null,
    schoolEmailTakenByOther: false,
    ...overrides,
  };
}

describe("emailDomainOf", () => {
  it("lấy tên miền sau dấu @ cuối cùng, đổi về chữ thường", () => {
    expect(emailDomainOf("SV.A@VKU.UDN.VN")).toBe("vku.udn.vn");
    expect(emailDomainOf('"a@b"@sv.dut.udn.vn')).toBe("sv.dut.udn.vn");
  });

  it("trả null khi không có tên miền", () => {
    expect(emailDomainOf("khong-co-a-cong")).toBeNull();
    expect(emailDomainOf("a@")).toBeNull();
  });
});

describe("decideOidcVerification (QT1)", () => {
  it("cấp DOMAIN_VERIFIED, trường và school_email khi email đã xác minh và đúng tên miền", () => {
    expect(decideOidcVerification(input())).toEqual({
      granted: true,
      universityId: UNIVERSITY_ID,
      schoolEmail: "sv.a@vku.udn.vn",
    });
  });

  it("email_verified = false nhưng đúng tên miền thì không cấp huy hiệu", () => {
    expect(decideOidcVerification(input({ emailVerified: false }))).toEqual({
      granted: false,
      reason: "EMAIL_NOT_VERIFIED",
    });
  });

  it("tên miền không có trong email_domains đang kích hoạt thì không cấp", () => {
    expect(decideOidcVerification(input({ email: "sv.a@gmail.com", domainMatch: null }))).toEqual({
      granted: false,
      reason: "DOMAIN_NOT_LISTED",
    });
  });

  it("không ghi đè tài khoản đã xác minh trước đó", () => {
    for (const verificationStatus of ["DOMAIN_VERIFIED", "MANUALLY_VERIFIED"] as const) {
      const current = { verificationStatus, universityId: UNIVERSITY_ID };
      expect(decideOidcVerification(input({ current }))).toEqual({
        granted: false,
        reason: "ALREADY_VERIFIED",
      });
    }
  });

  it("nâng tài khoản UNVERIFIED cùng trường đã khai báo", () => {
    const current = { verificationStatus: "UNVERIFIED" as const, universityId: UNIVERSITY_ID };
    expect(decideOidcVerification(input({ current })).granted).toBe(true);
  });

  it("không tự đổi trường khi tài khoản đã khai báo trường khác (để BTC/Admin đối chiếu)", () => {
    const current = {
      verificationStatus: "UNVERIFIED" as const,
      universityId: OTHER_UNIVERSITY_ID,
    };
    expect(decideOidcVerification(input({ current }))).toEqual({
      granted: false,
      reason: "UNIVERSITY_MISMATCH",
    });
  });

  it("không cấp khi email trường đã xác minh cho tài khoản khác", () => {
    expect(decideOidcVerification(input({ schoolEmailTakenByOther: true }))).toEqual({
      granted: false,
      reason: "SCHOOL_EMAIL_TAKEN",
    });
  });
});
