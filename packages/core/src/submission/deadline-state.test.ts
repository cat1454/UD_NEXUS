import { describe, expect, it } from "vitest";

import { submissionDeadlineState } from "./deadline-state";

describe("submissionDeadlineState", () => {
  it("đội chưa tạo hồ sơ là chưa nộp", () => {
    expect(submissionDeadlineState(null)).toBe("NOT_STARTED");
  });

  it("giữ bản nháp và cần sửa liên kết, gộp đã nộp với đang xét", () => {
    expect(submissionDeadlineState("DRAFT")).toBe("DRAFT");
    expect(submissionDeadlineState("LINK_FIX_REQUIRED")).toBe("LINK_FIX_REQUIRED");
    expect(submissionDeadlineState("SUBMITTED")).toBe("SUBMITTED");
    expect(submissionDeadlineState("UNDER_REVIEW")).toBe("SUBMITTED");
  });

  it("báo lỗi với trạng thái lạ thay vì đoán", () => {
    expect(() => submissionDeadlineState("WITHDRAWN")).toThrow(RangeError);
  });
});
