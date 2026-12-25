import { describe, expect, it } from "vitest";

import { buildResearchTopicEvent } from "./research-topic";

const BASE = {
  topicId: "0193b000-0000-7000-8000-000000000001",
  topicTitle: "Cảm biến giá rẻ",
  applicationId: "0193b000-0000-7000-8000-000000000002",
  recipientId: "0193b000-0000-7000-8000-000000000003",
} as const;

describe("buildResearchTopicEvent", () => {
  it("dẫn người nhận tới đúng nơi xử lý", () => {
    const projectId = "0193b000-0000-7000-8000-000000000004";
    expect(buildResearchTopicEvent({ ...BASE, kind: "APPLIED" }).payload.linkPath).toBe(
      "/lecturer/topics",
    );
    expect(buildResearchTopicEvent({ ...BASE, kind: "ACCEPTED", projectId }).payload.linkPath).toBe(
      `/research/${projectId}`,
    );
    expect(buildResearchTopicEvent({ ...BASE, kind: "DECLINED" }).payload.linkPath).toBe(
      "/research/topics?scope=applied",
    );
  });

  it("khóa chống trùng theo từng đơn và từng loại, tên đề tài dài nhất vẫn hợp lệ", () => {
    const event = buildResearchTopicEvent({
      ...BASE,
      kind: "APPLIED",
      topicTitle: "a".repeat(255),
    });
    expect(event.idempotencyKey).toContain(`rt:APPLIED:${BASE.applicationId}`);
    expect(event.payload.recipientIds).toEqual([BASE.recipientId]);
  });
});
