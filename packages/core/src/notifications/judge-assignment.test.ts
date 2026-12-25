import { describe, expect, it } from "vitest";

import { buildJudgeAssignmentEvent } from "./judge-assignment";

const id = (n: number) => `01a2ab4b-0000-7000-8000-00000000000${n}`;
const base = {
  kind: "ASSIGNED",
  judgeId: id(1),
  roundId: id(2),
  roundName: "Vòng 1",
  competitionTitle: "Ý tưởng sáng tạo",
  assignmentIds: [id(4), id(3)],
  dueAt: new Date("2026-12-25T15:15:00Z"),
} as const;

describe("buildJudgeAssignmentEvent", () => {
  it("gộp các bài của một lượt phân công và ghi hạn theo giờ Việt Nam", () => {
    const event = buildJudgeAssignmentEvent(base);
    expect(event.payload).toMatchObject({
      type: "JUDGE_ASSIGNED",
      recipientIds: [id(1)],
      title: "Bạn được phân công chấm 2 bài",
      linkPath: "/judge/assignments",
    });
    expect(event.payload.body).toContain("22:15 ngày 25/12/2026");
  });

  it("khóa chống trùng không phụ thuộc thứ tự bài nhưng khác giữa giao và chuyển", () => {
    const { idempotencyKey } = buildJudgeAssignmentEvent(base);
    expect(
      buildJudgeAssignmentEvent({ ...base, assignmentIds: [id(3), id(4)] }).idempotencyKey,
    ).toBe(idempotencyKey);
    expect(buildJudgeAssignmentEvent({ ...base, kind: "REPLACED" }).idempotencyKey).not.toBe(
      idempotencyKey,
    );
  });

  it("chưa có hạn chấm thì không nhắc hạn, tên cuộc thi rất dài vẫn hợp lệ", () => {
    const event = buildJudgeAssignmentEvent({
      ...base,
      competitionTitle: "x".repeat(3000),
      dueAt: null,
    });
    expect(event.payload.body).not.toContain("Hạn chấm");
  });
});
