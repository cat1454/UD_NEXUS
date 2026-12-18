import { describe, expect, it } from "vitest";

import { isLinkFixWindowOpen, SUBMISSION_LINK_FIX_WINDOW_MS } from "./link-recheck";

describe("QT8: hạn sửa theo giờ máy chủ", () => {
  const notifiedAt = Date.parse("2026-12-17T10:00:00Z");
  const deadline = new Date(notifiedAt + SUBMISSION_LINK_FIX_WINDOW_MS);

  it("cho phép tới đúng hạn và đóng cửa sổ ngay sau hạn", () => {
    expect(deadline.toISOString()).toBe("2026-12-18T10:00:00.000Z");
    expect(isLinkFixWindowOpen(deadline, new Date(deadline.getTime() - 1))).toBe(true);
    expect(isLinkFixWindowOpen(deadline, deadline)).toBe(true);
    expect(isLinkFixWindowOpen(deadline, new Date(deadline.getTime() + 1))).toBe(false);
  });
});
