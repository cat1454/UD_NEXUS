import { describe, expect, it } from "vitest";

import { historyPlaceholder } from "./history-state";

describe("historyPlaceholder", () => {
  it("chỉ coi là chưa có tin nhắn khi máy chủ đã trả lời", () => {
    expect(historyPlaceholder({ loaded: true, error: "" })).toBeNull();
    expect(historyPlaceholder({ loaded: false, error: "" })).toBe("Đang tải tin nhắn…");
    expect(historyPlaceholder({ loaded: false, error: "Mất kết nối" })).toBe(
      "Chưa đọc được tin nhắn cũ",
    );
  });
});
