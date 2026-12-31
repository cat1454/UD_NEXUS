import { describe, expect, it } from "vitest";

import { isRoundAccepting } from "./team-round-card";

const submissionDeadline = "2026-12-31T10:00:00.000Z";

describe("isRoundAccepting", () => {
  it("chỉ mời soạn hồ sơ khi vòng đang mở và chưa qua hạn", () => {
    const open = { status: "OPEN", submissionDeadline } as const;
    expect(isRoundAccepting(open, "2026-12-31T09:59:00.000Z")).toBe(true);
    expect(isRoundAccepting(open, submissionDeadline)).toBe(false);
    expect(isRoundAccepting({ status: "JUDGING", submissionDeadline }, undefined)).toBe(false);
  });
});
