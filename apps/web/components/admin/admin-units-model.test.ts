import { describe, expect, it } from "vitest";

import {
  COUNTED_UNIT_STATUSES,
  PENDING_UNITS_COUNT_URL,
  UNIT_REVIEW_REASON_MAX_LENGTH,
  UNVERIFIED_STUDENTS_COUNT_URL,
  adminUnitsTabHref,
  buildStudentsUrl,
  canAttachParentUnit,
  parentReviewText,
  buildUnitsUrl,
  parseAdminUnitsTab,
  studentVerificationBadge,
  studentsEmptyCopy,
  tabLabelWithCount,
  unitDecisionCopy,
  unitStatusCountUrl,
  unitsEmptyCopy,
  withUnitCounts,
} from "./admin-units-model";
import { describeStatus } from "@/components/ui";

describe("tab trên đường dẫn", () => {
  it("đọc ?tab= và quay về tab hồ sơ đơn vị khi giá trị lạ", () => {
    expect(parseAdminUnitsTab("students")).toBe("students");
    expect(parseAdminUnitsTab(["students", "units"])).toBe("students");
    expect(parseAdminUnitsTab("abc")).toBe("units");
    expect(parseAdminUnitsTab(undefined)).toBe("units");
  });

  it("ghi tab vào đường dẫn, bỏ tham số với tab mặc định và giữ tham số khác", () => {
    expect(adminUnitsTabHref("students", { pathname: "/admin/units", search: "" })).toBe(
      "/admin/units?tab=students",
    );
    expect(
      adminUnitsTabHref("units", { pathname: "/admin/units", search: "?tab=students&x=1" }),
    ).toBe("/admin/units?x=1");
    expect(adminUnitsTabHref("units", { pathname: "/admin/units", search: "?tab=students" })).toBe(
      "/admin/units",
    );
  });

  it("nhãn tab kèm số việc đang chờ", () => {
    expect(tabLabelWithCount("Hồ sơ đơn vị", 3)).toBe("Hồ sơ đơn vị · 3 chờ");
    expect(tabLabelWithCount("Hồ sơ đơn vị", 0)).toBe("Hồ sơ đơn vị");
    expect(tabLabelWithCount("Hồ sơ đơn vị", null)).toBe("Hồ sơ đơn vị");
  });
});

describe("đường dẫn truy vấn", () => {
  it("chỉ gửi bộ lọc có giá trị", () => {
    expect(buildUnitsUrl({ page: 2, status: "PENDING", universityId: "" })).toBe(
      "/api/v1/admin/organizer-units?page=2&size=50&status=PENDING",
    );
    expect(buildUnitsUrl({ page: 1, status: "", universityId: "u1" })).toBe(
      "/api/v1/admin/organizer-units?page=1&size=50&universityId=u1",
    );
    expect(
      buildStudentsUrl({ page: 1, status: "UNVERIFIED", universityId: "", keyword: "  Minh " }),
    ).toBe("/api/v1/admin/users?page=1&size=50&verificationStatus=UNVERIFIED&keyword=Minh");
  });

  it("đếm việc chờ chỉ xin một dòng", () => {
    expect(PENDING_UNITS_COUNT_URL).toContain("size=1");
    expect(PENDING_UNITS_COUNT_URL).toContain("status=PENDING");
    expect(UNVERIFIED_STUDENTS_COUNT_URL).toContain("verificationStatus=UNVERIFIED");
  });
});

describe("câu trống theo bộ lọc", () => {
  it("không ghi 'chờ' khi đang lọc Đã duyệt", () => {
    expect(unitsEmptyCopy("APPROVED", false).title).toBe("Chưa có đơn vị nào được duyệt");
    expect(unitsEmptyCopy("PENDING", false).title).toBe("Không còn hồ sơ chờ thẩm định");
    expect(unitsEmptyCopy("REJECTED", true).description).toContain("trường đã chọn");
    expect(unitsEmptyCopy("", false).title).toBe("Chưa có hồ sơ đơn vị");
  });

  it("ưu tiên nói về từ khóa khi đang tìm", () => {
    expect(
      studentsEmptyCopy("UNVERIFIED", { keyword: "Minh", filteredBySchool: false }).title,
    ).toBe('Không tìm thấy "Minh"');
    expect(studentsEmptyCopy("UNVERIFIED", { keyword: "", filteredBySchool: false }).title).toBe(
      "Không còn tài khoản chờ xác minh",
    );
  });
});

describe("hộp quyết định thẩm định", () => {
  it("nhãn xác nhận nói rõ hành động và câu hậu quả", () => {
    const approve = unitDecisionCopy("APPROVE", "CLB Tin học");
    expect(approve.title).toBe("Duyệt đơn vị CLB Tin học?");
    expect(approve.confirmLabel).toBe("Duyệt đơn vị");
    expect(approve.consequence).toContain("tạo được cuộc thi");
    const reject = unitDecisionCopy("REJECT", "CLB Tin học");
    expect(reject.variant).toBe("danger");
    expect(reject.confirmLabel).toBe("Từ chối đơn vị");
    expect(unitDecisionCopy("NEEDS_INFO", "X").reasonLabel).toBe("Cần bổ sung gì");
  });
});

describe("số đếm trên chip trạng thái hồ sơ", () => {
  it("mỗi trạng thái hỏi một dòng, đúng tham số", () => {
    expect(COUNTED_UNIT_STATUSES).toEqual(["PENDING", "NEEDS_INFO", "APPROVED", "REJECTED"]);
    expect(unitStatusCountUrl("NEEDS_INFO")).toBe(
      "/api/v1/admin/organizer-units?page=1&size=1&status=NEEDS_INFO",
    );
  });

  it("gắn số vào chip đã biết số, chip Tất cả và chip chưa biết số không có số", () => {
    const options = withUnitCounts({ PENDING: 3, APPROVED: 0 });
    expect(options.map((o) => [o.value, o.count])).toEqual([
      ["PENDING", 3],
      ["NEEDS_INFO", undefined],
      ["APPROVED", 0],
      ["REJECTED", undefined],
      ["", undefined],
    ]);
  });
});

describe("đơn vị quản lý trực tiếp (T-433)", () => {
  it("chỉ CLB, Đoàn, Hội chưa bị từ chối mới gắn được đơn vị quản lý", () => {
    const canAttach = (unitType: string, status = "APPROVED") =>
      canAttachParentUnit({ unitType, status });
    expect(["CLUB", "YOUTH_UNION", "STUDENT_ASSOCIATION"].map((type) => canAttach(type))).toEqual([
      true,
      true,
      true,
    ]);
    expect(["FACULTY", "UNIVERSITY"].map((type) => canAttach(type))).toEqual([false, false]);
    expect(canAttach("CLUB", "REJECTED")).toBe(false);
  });

  it("đúng 7 ngày vẫn chờ đơn vị quản lý, quá 7 ngày thì Quản trị duyệt thay", () => {
    const submittedAt = "2026-12-15T03:00:00.000Z";
    const deadline = new Date("2026-12-22T03:00:00.000Z");
    expect(parentReviewText("Đoàn trường", submittedAt, deadline)).toBe(
      "Đang chờ Đoàn trường duyệt, tới 10:00, 22/12.",
    );
    expect(parentReviewText("Đoàn trường", submittedAt, new Date(deadline.getTime() + 1))).toBe(
      "Đoàn trường chưa duyệt sau 7 ngày, bạn duyệt thay được.",
    );
  });
});

describe("huy hiệu xác minh sinh viên theo nhóm màu", () => {
  const tone = (row: { verificationStatus: string; awaitingIdentityUpdate: boolean }) =>
    describeStatus(studentVerificationBadge(row).status).tone;

  it("chưa xác minh là vàng, đã xác minh là xanh lá, bị từ chối là đỏ", () => {
    expect(tone({ verificationStatus: "UNVERIFIED", awaitingIdentityUpdate: false })).toBe(
      "warning",
    );
    expect(tone({ verificationStatus: "MANUALLY_VERIFIED", awaitingIdentityUpdate: false })).toBe(
      "success",
    );
    expect(tone({ verificationStatus: "DOMAIN_VERIFIED", awaitingIdentityUpdate: false })).toBe(
      "success",
    );
    expect(tone({ verificationStatus: "UNVERIFIED", awaitingIdentityUpdate: true })).toBe("danger");
  });

  it("nhãn tiếng Việt, không lộ mã", () => {
    expect(
      studentVerificationBadge({ verificationStatus: "UNVERIFIED", awaitingIdentityUpdate: true })
        .label,
    ).toBe("Đã từ chối · Chờ cập nhật");
    expect(
      studentVerificationBadge({
        verificationStatus: "DOMAIN_VERIFIED",
        awaitingIdentityUpdate: false,
      }).label,
    ).toBe("Xác thực theo tên miền");
    expect(
      studentVerificationBadge({ verificationStatus: "LẠ", awaitingIdentityUpdate: false }).label,
    ).toBe("Chưa xác minh");
  });

  it("trần lý do thẩm định khớp lược đồ", () => {
    expect(UNIT_REVIEW_REASON_MAX_LENGTH).toBe(2000);
  });
});
