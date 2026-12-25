import { describe, expect, it } from "vitest";

import { buildModerationAppealDecidedEvent } from "./moderation-appeal";

const INPUT = {
  appealId: "0193b000-0000-7000-8000-000000000021",
  userId: "0193b000-0000-7000-8000-000000000041",
  contentRestored: false,
} as const;

describe("buildModerationAppealDecidedEvent", () => {
  it("báo người khiếu nại khi được chấp nhận và nêu nội dung có hiện lại không", () => {
    const kept = buildModerationAppealDecidedEvent({ ...INPUT, decision: "ACCEPT" });
    const restored = buildModerationAppealDecidedEvent({
      ...INPUT,
      decision: "ACCEPT",
      contentRestored: true,
    });
    expect(kept.payload).toMatchObject({
      type: "MODERATION_APPEAL_ACCEPTED",
      recipientIds: [INPUT.userId],
      linkPath: "/me/appeals",
      body: "Quyết định xử lý đã được thu hồi.",
    });
    expect(restored.payload.body).toContain("nội dung của bạn đã hiện lại");
  });

  it("báo khi bị từ chối", () => {
    expect(
      buildModerationAppealDecidedEvent({ ...INPUT, decision: "REJECT" }).payload,
    ).toMatchObject({ type: "MODERATION_APPEAL_REJECTED", title: "Khiếu nại của bạn bị từ chối" });
  });
});
