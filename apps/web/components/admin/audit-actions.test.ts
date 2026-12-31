import { describe, expect, it } from "vitest";

import {
  AUDIT_ACTION_OPTIONS,
  auditActionName,
  describeAuditFilters,
  describeAuditRange,
  vnDateTimeToIso,
} from "./audit-actions";

const EMPTY = { actorId: "", action: "", from: "", to: "" };

describe("audit-actions", () => {
  it("gọi tên mã đã biết, mã lạ trả null", () => {
    expect(auditActionName("IDENTITY_VIEWED")).toBe("Xem danh tính người đăng ẩn danh");
    expect(auditActionName("NEW_ACTION")).toBeNull();
    expect(auditActionName("toString")).toBeNull();
  });

  it("không có hai hành động trùng tên", () => {
    const names = AUDIT_ACTION_OPTIONS.map((option) => option.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("đọc ô ngày giờ theo giờ Việt Nam", () => {
    expect(vnDateTimeToIso("2026-12-19T08:30")).toBe("2026-12-19T01:30:00.000Z");
    expect(vnDateTimeToIso("")).toBeUndefined();
  });

  it("nêu khoảng thời gian và điều kiện đang lọc", () => {
    expect(describeAuditRange(EMPTY)).toBe("toàn bộ thời gian");
    expect(describeAuditRange({ from: "2026-12-19T00:00", to: "2026-12-21T17:00" })).toBe(
      "từ 00:00, 19/12/2026 đến 17:00, 21/12/2026",
    );
    expect(describeAuditFilters(EMPTY)).toEqual([]);
    expect(describeAuditFilters({ ...EMPTY, action: "JUDGE_REMOVED", actorId: "abc" })).toEqual([
      "hành động Gỡ giám khảo",
      "người thực hiện abc",
    ]);
  });
});
