import { describe, expect, it } from "vitest";

import { acceptedStudentsText, advisorCapacity, advisorFullText, slotsLeft } from "./advisor-slots";

describe("advisor-slots", () => {
  it("trả thông báo khi hết suất hướng dẫn và null khi còn suất", () => {
    expect(advisorFullText({ advising: 5, max: 5, accepted: 0 })).toBe(
      "Bạn đã hướng dẫn đủ 5/5 đề tài. Chờ một đề tài nghiệm thu xong rồi nhận thêm.",
    );
    expect(advisorFullText({ advising: 6, max: 5, accepted: 1 })).toBe(
      "Bạn đã hướng dẫn đủ 6/5 đề tài. Chờ một đề tài nghiệm thu xong rồi nhận thêm.",
    );
    expect(advisorFullText({ advising: 4, max: 5, accepted: 0 })).toBeNull();
  });

  it("tính đúng suất còn lại, trạng thái và câu tổng kết", () => {
    expect(slotsLeft({ advising: 3, max: 5, accepted: 0 })).toBe(2);
    expect(slotsLeft({ advising: 6, max: 5, accepted: 0 })).toBe(0);
    expect(advisorCapacity({ advising: 5, max: 5, accepted: 0 })).toBe("FULL");
    expect(advisorCapacity({ advising: 4, max: 5, accepted: 2 })).toBe("CROWDED");
    expect(advisorCapacity({ advising: 4, max: 5, accepted: 1 })).toBeNull();
    expect(acceptedStudentsText({ advising: 3, max: 5, accepted: 0 })).toBe("");
  });
});
