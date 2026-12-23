import { describe, expect, it } from "vitest";

import { notifyPayloadSchema } from "./event";
import { buildResearchProgressEvents, type ResearchProgressKind } from "./research-progress";

const projectId = "01940000-0000-7000-8000-000000000010";
const transitionKey = "01940000-0000-7000-8000-000000000011";
const [a, b] = ["01940000-0000-7000-8000-000000000012", "01940000-0000-7000-8000-000000000013"];
const base = { projectId, projectTitle: "Đề tài mẫu", transitionKey };

describe("buildResearchProgressEvents", () => {
  it.each<ResearchProgressKind>([
    "TO_ADVISOR",
    "ADVISOR_ACCEPTED",
    "ADVISOR_RETURNED",
    "TO_UNIT",
    "UNIT_APPROVED",
    "UNIT_RETURNED",
    "TO_ACCEPTANCE",
    "ACCEPTANCE_RECORDED",
  ])("%s dựng được sự kiện NOTIFY hợp lệ, dẫn tới hồ sơ", (kind) => {
    const [event] = buildResearchProgressEvents({ ...base, kind, recipientIds: [b, a, b] });
    expect(notifyPayloadSchema.parse(event?.payload)).toMatchObject({
      type: `RESEARCH_${kind}`,
      eventGroup: "ROLE_EVENTS",
      recipientIds: [a, b],
      linkPath: `/research/${projectId}`,
    });
    expect(event?.payload.body).toContain("Đề tài “Đề tài mẫu”.");
  });

  it("không có người nhận thì không phát sự kiện", () => {
    expect(buildResearchProgressEvents({ ...base, kind: "TO_UNIT", recipientIds: [] })).toEqual([]);
  });

  it("mỗi lần chuyển bước có khóa chống trùng riêng", () => {
    const key = (transition: string) =>
      buildResearchProgressEvents({
        ...base,
        kind: "TO_ADVISOR",
        transitionKey: transition,
        recipientIds: [a],
      })[0]?.idempotencyKey;
    expect(key(`${projectId}:r0`)).not.toBe(key(`${projectId}:r1`));
  });
});
