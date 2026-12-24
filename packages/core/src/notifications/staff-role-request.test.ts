import { describe, expect, it } from "vitest";

import { buildStaffRoleRequestDecidedEvent } from "./staff-role-request";

const USER = "0194f000-0000-7000-8000-00000000000a";
const REQUEST = "0194f000-0000-7000-8000-00000000000b";

const decided = (decision: "APPROVE" | "REJECT", reason = "Không có trong danh sách khoa") =>
  buildStaffRoleRequestDecidedEvent({ userId: USER, requestId: REQUEST, decision, reason });

describe("buildStaffRoleRequestDecidedEvent", () => {
  it("duyệt: dẫn tới khu Giảng viên và không gửi ghi chú nội bộ", () => {
    const event = decided("APPROVE", "Đã gọi cho khoa");
    expect(event).toMatchObject({
      aggregateId: USER,
      idempotencyKey: `notify:staff-role-request:${REQUEST}`,
      payload: { type: "STAFF_ROLE_APPROVED", recipientIds: [USER], linkPath: "/lecturer" },
    });
    expect(event.payload.body).not.toContain("Đã gọi cho khoa");
  });

  it("từ chối: kèm lý do và dẫn về trang gửi lại yêu cầu", () => {
    expect(decided("REJECT").payload).toMatchObject({
      type: "STAFF_ROLE_REJECTED",
      body: "Bạn có thể gửi lại yêu cầu. Lý do: Không có trong danh sách khoa",
      linkPath: "/lecturer/link",
    });
  });
});
