import { describe, expect, it } from "vitest";

import {
  PENDING_UNITS_COUNT_URL,
  UNVERIFIED_STUDENTS_COUNT_URL,
  adminUnitsTabHref,
  buildStudentsUrl,
  buildUnitsUrl,
  parseAdminUnitsTab,
  studentsEmptyCopy,
  tabLabelWithCount,
  unitDecisionCopy,
  unitsEmptyCopy,
} from "./admin-units-model";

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
