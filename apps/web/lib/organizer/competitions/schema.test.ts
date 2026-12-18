import { describe, expect, it } from "vitest";
import { competitionDraftFormSchema, competitionDraftSchema } from "./schema";

const payload = {
  unitId: "019b2f7a-7c50-7000-8000-000000000001",
  template: "HACKATHON_48H",
  title: "UD Hackathon",
  slug: "ud-hackathon",
  field: "Công nghệ",
  registrationDeadline: "2027-01-15T10:00:00.000Z",
  teamSizeMin: 3,
  teamSizeMax: 5,
  minUniversities: 2,
  rounds: [{ name: "Chung kết", opensAt: "2027-01-20T00:00:00.000Z", deadlineAt: "2027-01-22T00:00:00.000Z", judgingDeadlineAt: "2027-01-23T00:00:00.000Z" }],
  rubric: [
    { name: "Tính khả thi", description: "Có thể triển khai.", priority: 1 },
    { name: "Đổi mới", description: "Có điểm mới.", priority: 2 },
    { name: "Tác động", description: "Tạo tác động tích cực.", priority: 3 },
  ],
  dropPrompt: "Làm sao cải thiện giao thông quanh trường học?",
  dropQuestions: ["Ai được lợi nhiều nhất?"],
  dropSchedule: [{ startsAt: "2027-01-16T13:00:00.000Z" }],
};

describe("competition draft contract", () => {
  it("accepts an API-83/API-84 body matching the documented structure", () => {
    expect(competitionDraftSchema.parse(payload)).toEqual(payload);
  });

  it("requires 3–5 rubric criteria and distinct tie-break order", () => {
    expect(competitionDraftSchema.safeParse({ ...payload, rubric: payload.rubric.slice(0, 2) }).success).toBe(false);
    expect(competitionDraftSchema.safeParse({ ...payload, rubric: payload.rubric.map((item) => ({ ...item, priority: 1 })) }).success).toBe(false);
  });

  it("checks team constraints and round chronology", () => {
    expect(competitionDraftSchema.safeParse({ ...payload, teamSizeMin: 6 }).success).toBe(false);
    expect(competitionDraftSchema.safeParse({ ...payload, rounds: [{ ...payload.rounds[0]!, deadlineAt: "2027-01-19T00:00:00.000Z" }] }).success).toBe(false);
  });

  it("requires registration to close before round one and avoids overlapping official sessions", () => {
    expect(competitionDraftSchema.safeParse({ ...payload, registrationDeadline: "2027-01-21T00:00:00.000Z" }).success).toBe(false);
    expect(competitionDraftSchema.safeParse({ ...payload, dropSchedule: [{ startsAt: "2027-01-16T13:00:00.000Z" }, { startsAt: "2027-01-16T13:04:00.000Z" }] }).success).toBe(false);
  });

  it("transforms datetime-local form fields to the server ISO-8601 contract", () => {
    const input = {
      ...payload,
      registrationDeadline: "2027-01-15T10:00",
      teamSizeMin: "3",
      teamSizeMax: "5",
      minUniversities: "2",
      rounds: [{ ...payload.rounds[0]!, opensAt: "2027-01-20T00:00", deadlineAt: "2027-01-22T00:00", judgingDeadlineAt: "2027-01-23T00:00" }],
      rubric: payload.rubric.map((item) => ({ ...item, priority: String(item.priority) })),
      dropSchedule: [{ startsAt: "2027-01-16T13:00" }],
    };
    const parsed = competitionDraftFormSchema.parse(input);
    expect(parsed.registrationDeadline).toMatch(/^2027-01-15T/);
    expect(parsed.rounds[0]?.opensAt).toContain("Z");
    expect(parsed.teamSizeMin).toBe(3);
  });
});
