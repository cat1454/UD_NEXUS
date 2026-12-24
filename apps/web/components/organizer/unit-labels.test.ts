import { describe, expect, it } from "vitest";

import {
  formatUniversityOption,
  formatVnDate,
  formatVnDateTime,
  invitationExpiry,
  invitationStatusText,
  memberRoleText,
  reinvitableInvitationIds,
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
    expect(unitTypeText("YOUTH_UNION")).toBe("Đoàn Thanh niên");
    expect(unitTypeText("STUDENT_ASSOCIATION")).toBe("Hội Sinh viên");
    expect(unitTypeText("YOUTH_UNION_BRANCH")).toBe("Liên chi Đoàn");
    expect(unitTypeText("STUDENT_ASSOC_BRANCH")).toBe("Liên chi Hội");
    expect(unitTypeText("EQUIVALENT_UNIT")).toBe("Ban / Đơn vị tương đương");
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

describe("hạn lời mời", () => {
  const now = new Date("2026-12-20T03:00:00.000Z");

  it("còn nhiều ngày thì ghi ngày hết hạn và số ngày còn lại", () => {
    expect(invitationExpiry("2026-12-26T03:00:00.000Z", now)).toEqual({
      text: "Hết hạn 26/12 · còn 6 ngày",
      soon: false,
      expired: false,
    });
  });

  it("còn dưới một ngày thì ghi giờ và báo sắp hết hạn", () => {
    expect(invitationExpiry("2026-12-20T08:30:00.000Z", now)).toEqual({
      text: "Hết hạn 15:30, 20/12 · còn 6 giờ",
      soon: true,
      expired: false,
    });
  });

  it("đã quá hạn hoặc mốc lạ", () => {
    expect(invitationExpiry("2026-12-19T03:00:00.000Z", now).expired).toBe(true);
    expect(invitationExpiry("abc", now).text).toBe("Chưa rõ hạn");
  });
});

describe("lời mời nào được mời lại", () => {
  it("chỉ lời mời mới nhất của mỗi email, và chỉ khi đã hết hạn", () => {
    const ids = reinvitableInvitationIds([
      { invitationId: "new-a", email: "a@udn.vn", status: "PENDING" },
      { invitationId: "old-a", email: "A@udn.vn", status: "EXPIRED" },
      { invitationId: "b", email: "b@udn.vn", status: "EXPIRED" },
      { invitationId: "c", email: "c@udn.vn", status: "ACCEPTED" },
      { invitationId: "d", email: "d@udn.vn", status: "REVOKED" },
    ]);
    expect([...ids]).toEqual(["b"]);
  });
});
