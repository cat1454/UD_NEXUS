import { describe, expect, it } from "vitest";

import {
  formatUniversityOption,
  formatVnDate,
  formatVnDateTime,
  invitationStatusText,
  memberRoleText,
  unitStatusText,
  unitTypeText,
} from "./unit-labels";

describe("nhãn đơn vị tổ chức", () => {
  it("dùng cùng một nhãn trạng thái cho Ban tổ chức và Quản trị", () => {
    expect(unitStatusText("PENDING")).toBe("Chờ thẩm định");
    expect(unitStatusText("NEEDS_INFO")).toBe("Cần bổ sung hồ sơ");
    expect(unitStatusText("APPROVED")).toBe("Đã duyệt");
    expect(unitStatusText("REJECTED")).toBe("Từ chối");
    expect(unitStatusText("WHATEVER")).toBe("Chưa rõ trạng thái");
  });

  it("không lộ mã nội bộ cho vai trò, loại đơn vị và lời mời", () => {
    expect(memberRoleText("LEAD")).toBe("Chủ trì");
    expect(memberRoleText("COLLABORATOR")).toBe("Cộng tác viên");
    expect(memberRoleText(null)).toBe("Cộng tác viên");
    expect(unitTypeText("CLUB")).toBe("Câu lạc bộ / Đội / Nhóm");
    expect(unitTypeText("YOUTH_UNION")).toBe("Đoàn Thanh niên / Hội Sinh viên");
    expect(unitTypeText("X")).toBe("Đơn vị khác");
    expect(invitationStatusText("PENDING")).toBe("Chờ nhận lời");
    expect(invitationStatusText("EXPIRED")).toBe("Đã hết hạn");
  });

  it("định dạng tên trường thống nhất 'Tên (MÃ)'", () => {
    expect(formatUniversityOption({ code: "DUT", name: "ĐH Bách khoa" })).toBe(
      "ĐH Bách khoa (DUT)",
    );
  });

  it("hiển thị giờ Việt Nam dạng HH:mm, dd/MM và thêm năm khi khác năm", () => {
    const now = new Date("2026-12-20T03:00:00.000Z");
    expect(formatVnDateTime("2026-12-20T02:12:00.000Z", now)).toBe("09:12, 20/12");
    expect(formatVnDateTime("2025-01-02T17:30:00.000Z", now)).toBe("00:30, 03/01/2025");
    expect(formatVnDateTime(null, now)).toBe("—");
    expect(formatVnDateTime("không phải ngày", now)).toBe("—");
    expect(formatVnDate("2026-12-25T20:00:00.000Z", now)).toBe("26/12");
  });
});
