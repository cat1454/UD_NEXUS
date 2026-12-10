import { describe, expect, it } from "vitest";

import {
  SCHOOL_EMAIL_OTP_HOUR_WINDOW_SECONDS,
  SCHOOL_EMAIL_OTP_MAX_ATTEMPTS,
  SCHOOL_EMAIL_OTP_MAX_PER_HOUR,
  SCHOOL_EMAIL_OTP_RESEND_SECONDS,
  SCHOOL_EMAIL_OTP_TTL_SECONDS,
  STUDENT_CODE_MAX_LENGTH,
  normalizeSchoolEmail,
  schoolEmailCooldownKey,
  schoolEmailHourlyKey,
  schoolEmailOtpKey,
  schoolEmailTargetCooldownKey,
  schoolEmailTargetHourlyKey,
} from "./school-email";

describe("school-email OTP pure helpers (D18, ADR-15)", () => {
  it("định nghĩa đúng các hằng số thời hạn và giới hạn", () => {
    expect(SCHOOL_EMAIL_OTP_TTL_SECONDS).toBe(600);
    expect(SCHOOL_EMAIL_OTP_RESEND_SECONDS).toBe(60);
    expect(SCHOOL_EMAIL_OTP_HOUR_WINDOW_SECONDS).toBe(3600);
    expect(SCHOOL_EMAIL_OTP_MAX_PER_HOUR).toBe(5);
    expect(SCHOOL_EMAIL_OTP_MAX_ATTEMPTS).toBe(5);
    expect(STUDENT_CODE_MAX_LENGTH).toBe(20);
  });

  it("chuẩn hóa email trường và dựng đúng khóa Redis theo userId và băm email", () => {
    expect(normalizeSchoolEmail("  SV.A@SV1.DUT.UDN.VN ")).toBe("sv.a@sv1.dut.udn.vn");
    expect(schoolEmailOtpKey("u-1")).toBe("verify_email:u-1");
    expect(schoolEmailCooldownKey("u-1")).toBe("verify_email_cooldown:u-1");
    expect(schoolEmailHourlyKey("u-1")).toBe("verify_email_hourly:u-1");
    expect(schoolEmailTargetCooldownKey("abc123")).toBe("verify_email_cooldown:email:abc123");
    expect(schoolEmailTargetHourlyKey("abc123")).toBe("verify_email_hourly:email:abc123");
  });
});
