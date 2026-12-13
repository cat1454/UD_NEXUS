import { describe, expect, it } from "vitest";

import { ConfigError } from "../env";

import {
  CROCKFORD_BASE32_ALPHABET,
  TEAM_INVITE_CODE_PATTERN,
  TEAM_INVITE_DEFAULT_TTL_DAYS,
  buildInviteCodeFromRandom,
  buildTeamInviteLink,
  computeInviteExpiresAt,
  formatInviteCode,
  normalizeInviteCode,
  readTeamInviteTtlDays,
} from "./invite";

describe("mã mời Crockford Base32 và đường dẫn mời (T-021)", () => {
  it("bảng ký tự có đúng 32 ký tự chuẩn Crockford Base32, loại bỏ I, L, O, U", () => {
    expect(CROCKFORD_BASE32_ALPHABET).toHaveLength(32);
    expect(new Set(CROCKFORD_BASE32_ALPHABET).size).toBe(32);
    for (const excluded of ["I", "L", "O", "U"]) {
      expect(CROCKFORD_BASE32_ALPHABET).not.toContain(excluded);
    }
  });

  it("buildInviteCodeFromRandom sinh đúng 6 ký tự khớp alphabet và gọi nextInt(32) 6 lần", () => {
    const calls: number[] = [];
    const indices = [0, 9, 10, 17, 25, 31];
    let i = 0;
    const code = buildInviteCodeFromRandom((max) => {
      calls.push(max);
      const val = indices[i] ?? 0;
      i += 1;
      return val;
    });

    expect(calls).toEqual([32, 32, 32, 32, 32, 32]);
    expect(code).toBe("09AHSZ");
    expect(code).toMatch(TEAM_INVITE_CODE_PATTERN);
    expect(formatInviteCode(code)).toBe("09A-HSZ");
  });

  it("buildInviteCodeFromRandom ném RangeError khi nguồn ngẫu nhiên trả chỉ số ngoài [0..31]", () => {
    expect(() => buildInviteCodeFromRandom(() => -1)).toThrow(RangeError);
    expect(() => buildInviteCodeFromRandom(() => 32)).toThrow(RangeError);
    expect(() => buildInviteCodeFromRandom(() => 1.5)).toThrow(RangeError);
  });

  it("formatInviteCode từ chối chuỗi sai độ dài hoặc chứa ký tự cấm I/L/O/U", () => {
    expect(() => formatInviteCode("ABC12")).toThrow();
    expect(() => formatInviteCode("ABC1234")).toThrow();
    expect(() => formatInviteCode("ABCI23")).toThrow();
    expect(() => formatInviteCode("ABCL23")).toThrow();
    expect(() => formatInviteCode("ABCO23")).toThrow();
    expect(() => formatInviteCode("ABCU23")).toThrow();
    expect(() => formatInviteCode("abc123")).toThrow();
  });

  it("normalizeInviteCode chuẩn hóa hoa thường, bỏ gạch/dấu cách và ánh xạ O->0, I/L->1", () => {
    expect(normalizeInviteCode("ab0-11z")).toBe("AB011Z");
    expect(normalizeInviteCode("  o i l - 2 3 4  ")).toBe("011234");
    expect(normalizeInviteCode("ABC-DEF")).toBe("ABCDEF");
    expect(normalizeInviteCode("ABU-123")).toBeNull();
    expect(normalizeInviteCode("SHORT")).toBeNull();
  });

  it("buildTeamInviteLink dựng URL đúng origin và mã hóa token", () => {
    expect(buildTeamInviteLink("https://nexus.udn.vn/", "abc_123-XYZ")).toBe(
      "https://nexus.udn.vn/teams/join?token=abc_123-XYZ",
    );
    expect(buildTeamInviteLink("http://localhost:3000", "a+b/c=")).toBe(
      "http://localhost:3000/teams/join?token=a%2Bb%2Fc%3D",
    );
    expect(() => buildTeamInviteLink("http://localhost:3000", "   ")).toThrow();
  });

  it("computeInviteExpiresAt cộng đúng số ngày TTL tính theo UTC", () => {
    const now = new Date("2026-12-13T10:00:00.000Z");
    expect(computeInviteExpiresAt(now, 7).toISOString()).toBe("2026-12-20T10:00:00.000Z");
    expect(computeInviteExpiresAt(now, 1).toISOString()).toBe("2026-12-14T10:00:00.000Z");
    expect(() => computeInviteExpiresAt(now, 0)).toThrow(RangeError);
    expect(() => computeInviteExpiresAt(now, 366)).toThrow(RangeError);
  });

  it("readTeamInviteTtlDays dùng mặc định 7 ngày và báo ConfigError khi cấu hình sai", () => {
    expect(readTeamInviteTtlDays({})).toBe(TEAM_INVITE_DEFAULT_TTL_DAYS);
    expect(readTeamInviteTtlDays({ TEAM_INVITE_TTL_DAYS: "   " })).toBe(7);
    expect(readTeamInviteTtlDays({ TEAM_INVITE_TTL_DAYS: "14" })).toBe(14);
    expect(readTeamInviteTtlDays({ TEAM_INVITE_TTL_DAYS: "1" })).toBe(1);
    expect(readTeamInviteTtlDays({ TEAM_INVITE_TTL_DAYS: "365" })).toBe(365);

    for (const bad of ["0", "-5", "366", "7.5", "abc"]) {
      expect(() => readTeamInviteTtlDays({ TEAM_INVITE_TTL_DAYS: bad })).toThrow(ConfigError);
    }
  });
});
