import { describe, expect, it } from "vitest";

import {
  SCHOOL_EMAIL_OTP_MAX_ATTEMPTS,
  SCHOOL_EMAIL_OTP_MAX_PER_HOUR,
  SCHOOL_EMAIL_OTP_RESEND_SECONDS,
  SCHOOL_EMAIL_OTP_TTL_SECONDS,
  generateSchoolEmailOtpCode,
  hashSchoolEmailOtp,
  normalizeSchoolEmail,
  schoolEmailCooldownKey,
  schoolEmailHourlyKey,
  schoolEmailOtpKey,
  verifySchoolEmailOtpHash,
} from "./school-email";

describe("school-email OTP helpers (ADR-15)", () => {
  it("định nghĩa đúng các hằng số thời hạn và giới hạn", () => {
    expect(SCHOOL_EMAIL_OTP_TTL_SECONDS).toBe(600);
    expect(SCHOOL_EMAIL_OTP_RESEND_SECONDS).toBe(60);
    expect(SCHOOL_EMAIL_OTP_MAX_PER_HOUR).toBe(5);
    expect(SCHOOL_EMAIL_OTP_MAX_ATTEMPTS).toBe(5);
  });

  it("chuẩn hóa email trường và dựng đúng khóa Redis", () => {
    expect(normalizeSchoolEmail("  SV.A@SV1.DUT.UDN.VN ")).toBe("sv.a@sv1.dut.udn.vn");
    expect(schoolEmailOtpKey("u-1")).toBe("verify_email:u-1");
    expect(schoolEmailCooldownKey("u-1")).toBe("verify_email_cooldown:u-1");
    expect(schoolEmailHourlyKey("u-1")).toBe("verify_email_hourly:u-1");
  });

  it("sinh mã OTP đúng 6 chữ số kể cả khi có số 0 đứng đầu", () => {
    for (let i = 0; i < 30; i += 1) {
      expect(generateSchoolEmailOtpCode()).toMatch(/^\d{6}$/);
    }
  });

  it("băm và kiểm tra SHA-256 timing-safe theo userId + schoolEmail + code", () => {
    const hash = hashSchoolEmailOtp("u-1", "SV.A@dut.udn.vn", "012345");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(
      verifySchoolEmailOtpHash(hash, hashSchoolEmailOtp("u-1", "sv.a@dut.udn.vn", "012345")),
    ).toBe(true);
    expect(
      verifySchoolEmailOtpHash(hash, hashSchoolEmailOtp("u-1", "sv.a@dut.udn.vn", "012346")),
    ).toBe(false);
    expect(
      verifySchoolEmailOtpHash(hash, hashSchoolEmailOtp("u-2", "sv.a@dut.udn.vn", "012345")),
    ).toBe(false);
    expect(verifySchoolEmailOtpHash(hash, "not-hex")).toBe(false);
  });
});
