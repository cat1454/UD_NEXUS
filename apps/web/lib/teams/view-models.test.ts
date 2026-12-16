// Kiểm thử đơn vị cho view-models và one-time invite link storage của T-052.
import { describe, expect, it } from "vitest";

import {
  describeEligibilityMissingItems,
  describeTeamStatusLabel,
  describeVerificationBadge,
  formatRetryAfterDuration,
  formatTeamMemberRole,
  formatTeamSource,
  inspectInviteCodeInput,
  isUuidString,
  validateInviteCodeBeforeSubmit,
  validateTeamName,
} from "./view-models";

describe("inspectInviteCodeInput & validateInviteCodeBeforeSubmit (U06)", () => {
  it("chấp nhận chữ thường, dấu cách, gạch ngang và chuẩn hóa O→0, I/L→1 thành XXX-XXX", () => {
    expect(inspectInviteCodeInput("k7x p3m")).toEqual({
      formatted: "K7X-P3M",
      normalizedRaw: "K7XP3M",
      formatWarning: null,
    });
    expect(inspectInviteCodeInput("  oil-abc  ")).toEqual({
      formatted: "011-ABC",
      normalizedRaw: "011ABC",
      formatWarning: null,
    });
    expect(validateInviteCodeBeforeSubmit("k7x p3m")).toBeNull();
    expect(validateInviteCodeBeforeSubmit("K7X-P3M")).toBeNull();
  });

  it("không báo cảnh báo sớm khi người dùng chưa nhập đủ 6 ký tự", () => {
    expect(inspectInviteCodeInput("")).toEqual({
      formatted: null,
      normalizedRaw: null,
      formatWarning: null,
    });
    expect(inspectInviteCodeInput("k7x")).toEqual({
      formatted: null,
      normalizedRaw: null,
      formatWarning: null,
    });
  });

  it("cảnh báo rõ khi chứa chữ U hoặc sai độ dài", () => {
    expect(inspectInviteCodeInput("K7U-P3M").formatWarning).toContain("không dùng chữ U");
    expect(inspectInviteCodeInput("K7X-P3M9").formatWarning).toContain("đúng 6 ký tự");
    expect(validateInviteCodeBeforeSubmit("")).toContain("Nhập mã mời");
    expect(validateInviteCodeBeforeSubmit("abc")).toContain("đúng 6 ký tự");
    expect(validateInviteCodeBeforeSubmit("K7U-P3M")).toContain("không đúng định dạng");
  });
});

describe("validateTeamName (U05)", () => {
  it("chấp nhận tên hợp lệ và từ chối tên rỗng hoặc vượt 120 ký tự", () => {
    expect(validateTeamName("Đội Bách Kinh VKU")).toBeNull();
    expect(validateTeamName("   ")).toContain("Nhập tên đội");
    expect(validateTeamName("A".repeat(121))).toContain("120");
  });
});

describe("describeEligibilityMissingItems (QT3)", () => {
  it("trả mảng rỗng khi đội đã đủ điều kiện", () => {
    expect(
      describeEligibilityMissingItems(
        { eligible: true, memberCount: 3, universityCount: 2, reasons: [] },
        { minTeamSize: 3, maxTeamSize: 5, minUniversities: 2 },
        [
          { code: "DUT", name: "ĐH Bách khoa" },
          { code: "VKU", name: "ĐH CNTT & TT Việt - Hàn" },
        ],
      ),
    ).toEqual([]);
  });

  it("nêu rõ từng điều kiện còn thiếu (sĩ số và số trường khác nhau)", () => {
    const missing = describeEligibilityMissingItems(
      {
        eligible: false,
        memberCount: 2,
        universityCount: 1,
        reasons: ["TEAM_TOO_SMALL", "INSUFFICIENT_UNIVERSITIES"],
      },
      { minTeamSize: 3, maxTeamSize: 5, minUniversities: 2 },
      [
        { code: "DUE", name: "ĐH Kinh tế" },
        { code: "DUE", name: "ĐH Kinh tế" },
      ],
    );
    expect(missing).toHaveLength(2);
    expect(missing[0]).toContain("tối thiểu 1 thành viên");
    expect(missing[1]).toContain("tối thiểu 1 trường thành viên ĐHĐN khác");
    expect(missing[1]).toContain("DUE");
  });

  it("xử lý trường hợp vượt quá quy mô tối đa", () => {
    const missing = describeEligibilityMissingItems(
      {
        eligible: false,
        memberCount: 6,
        universityCount: 2,
        reasons: ["TEAM_TOO_LARGE"],
      },
      { minTeamSize: 3, maxTeamSize: 5, minUniversities: 2 },
      [{ code: "DUT", name: "ĐH Bách khoa" }],
    );
    expect(missing).toEqual(["Đội đang vượt 1 thành viên so với giới hạn tối đa 5 người."]);
  });
});

describe("format helpers", () => {
  it("định dạng thời gian chờ 429 theo giây, phút và giờ", () => {
    expect(formatRetryAfterDuration(45)).toBe("45 giây");
    expect(formatRetryAfterDuration(120)).toBe("2 phút");
    expect(formatRetryAfterDuration(3600)).toBe("1 giờ");
    expect(formatRetryAfterDuration(5400)).toBe("1 giờ 30 phút");
  });

  it("ánh xạ nhãn vai trò, nguồn đội, trạng thái đội và trạng thái xác minh bằng tiếng Việt", () => {
    expect(formatTeamMemberRole("LEADER")).toBe("Trưởng nhóm");
    expect(formatTeamMemberRole("MEMBER")).toBe("Thành viên");
    expect(formatTeamSource("DIRECT")).toBeNull();
    expect(formatTeamSource("DROP_SESSION")).toContain("Phiên ghép đội");
    expect(describeTeamStatusLabel("RECRUITING")).toBe("Đang tìm thêm thành viên");
    expect(describeTeamStatusLabel("ELIGIBLE")).toBe("Đủ điều kiện dự thi");
    expect(describeTeamStatusLabel("WITHDRAWN")).toBe("Đã rút khỏi cuộc thi");
    expect(describeVerificationBadge("DOMAIN_VERIFIED")).toEqual({
      statusKey: "APPROVED",
      label: "Đã xác thực trường",
    });
    expect(describeVerificationBadge("MANUALLY_VERIFIED")).toEqual({
      statusKey: "APPROVED",
      label: "Đã xác minh thủ công",
    });
    expect(describeVerificationBadge("UNVERIFIED")).toEqual({
      statusKey: "PENDING",
      label: "Chờ đối chiếu",
    });
  });

  it("kiểm định dạng UUID chuẩn", () => {
    expect(isUuidString("0194b4d2-8a4f-7b20-9a10-123456789abc")).toBe(true);
    expect(isUuidString("not-a-uuid")).toBe(false);
  });
});
