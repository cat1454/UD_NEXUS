import { afterEach, describe, expect, it, vi } from "vitest";

import {
  generateSchoolEmailOtpCode,
  hashSchoolEmailOtp,
  hashSchoolEmailTarget,
  verifySchoolEmailOtpHash,
} from "./school-email-otp";

describe("server school-email OTP crypto helpers (D18, ADR-15)", () => {
  it("sinh mã OTP đúng 6 chữ số kể cả khi có số 0 đứng đầu", () => {
    for (let i = 0; i < 30; i += 1) {
      expect(generateSchoolEmailOtpCode()).toMatch(/^\d{6}$/);
    }
  });

  it("băm địa chỉ email trường thành khóa SHA-256 64 ký tự hex không phân biệt hoa thường", () => {
    const h1 = hashSchoolEmailTarget("  SV.A@SV1.DUT.UDN.VN ");
    const h2 = hashSchoolEmailTarget("sv.a@sv1.dut.udn.vn");
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h1).toBe(h2);
    expect(h1).not.toContain("sv.a");
  });

  it("băm và kiểm tra SHA-256 mặc định theo userId + schoolEmail + code", () => {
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

  it("dùng HMAC-SHA256 khi cấu hình khóa bí mật OTP_HMAC_SECRET", () => {
    const plainSha = hashSchoolEmailOtp("u-1", "sv.a@dut.udn.vn", "012345");
    const hmacA = hashSchoolEmailOtp("u-1", "SV.A@dut.udn.vn", "012345", "secret-key-a");
    const hmacB = hashSchoolEmailOtp("u-1", "sv.a@dut.udn.vn", "012345", "secret-key-b");

    expect(hmacA).toMatch(/^[0-9a-f]{64}$/);
    expect(hmacA).not.toBe(plainSha);
    expect(hmacA).not.toBe(hmacB);
    expect(
      verifySchoolEmailOtpHash(
        hmacA,
        hashSchoolEmailOtp("u-1", "sv.a@dut.udn.vn", "012345", "secret-key-a"),
      ),
    ).toBe(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fail-closed ở production nếu thiếu OTP_HMAC_SECRET hoặc khóa ngắn hơn 32 ký tự", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => hashSchoolEmailOtp("u-1", "sv.a@dut.udn.vn", "012345", undefined)).toThrow(
      /ít nhất 32 ký tự/,
    );
    expect(() => hashSchoolEmailOtp("u-1", "sv.a@dut.udn.vn", "012345", "short")).toThrow(
      /ít nhất 32 ký tự/,
    );
    expect(hashSchoolEmailOtp("u-1", "sv.a@dut.udn.vn", "012345", "k".repeat(32))).toMatch(
      /^[0-9a-f]{64}$/,
    );
  });
});
