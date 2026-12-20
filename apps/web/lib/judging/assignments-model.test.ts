import { describe, expect, it } from "vitest";

import {
  buildJudgeAssignmentsQuery,
  buildJudgeAssignmentsUrlParams,
  describeAssignmentStatus,
  formatJudgingDeadline,
  hasActiveAssignmentFilters,
  mergeCompetitionOptions,
  mergeRoundOptions,
  scopeRoundOptions,
  summarizeAssignments,
  type JudgeAssignmentListItem,
} from "./assignments-model";

const sampleItem = (overrides: Partial<JudgeAssignmentListItem> = {}): JudgeAssignmentListItem => ({
  assignmentId: "11111111-1111-4111-8111-111111111111",
  competitionId: "22222222-2222-4222-8222-222222222222",
  competitionName: "Cuộc thi Sáng tạo 2026",
  roundId: "33333333-3333-4333-8333-333333333333",
  roundName: "Vòng Sơ khảo",
  submissionId: "44444444-4444-4444-8444-444444444444",
  teamName: "Đội Alpha",
  assignmentStatus: "ASSIGNED",
  scoreStatus: null,
  judgingDeadlineAt: "2026-12-25T10:00:00.000Z",
  linkWarning: false,
  ...overrides,
});

describe("assignments-model", () => {
  it("maps assignment statuses to Vietnamese labels", () => {
    expect(describeAssignmentStatus("ASSIGNED").label).toBe("Chưa chấm");
    expect(describeAssignmentStatus("IN_PROGRESS").label).toBe("Đang chấm");
    expect(describeAssignmentStatus("LOCKED").label).toBe("Đã khóa");
  });

  it("builds API-110 query strings and URL params cleanly", () => {
    expect(buildJudgeAssignmentsQuery({ competitionId: "", roundId: "", status: "" }, 1, 20)).toBe(
      "page=1&size=20",
    );

    expect(
      buildJudgeAssignmentsQuery(
        {
          competitionId: "comp-1",
          roundId: "round-1",
          status: "IN_PROGRESS",
        },
        2,
        10,
      ),
    ).toBe("competitionId=comp-1&roundId=round-1&status=IN_PROGRESS&page=2&size=10");

    expect(buildJudgeAssignmentsUrlParams({ competitionId: "", roundId: "", status: "" }, 1)).toBe(
      "",
    );
    expect(
      buildJudgeAssignmentsUrlParams({ competitionId: "c1", roundId: "", status: "LOCKED" }, 3),
    ).toBe("?competitionId=c1&status=LOCKED&page=3");
  });

  it("detects active filters", () => {
    expect(hasActiveAssignmentFilters({ competitionId: "", roundId: "", status: "" })).toBe(false);
    expect(hasActiveAssignmentFilters({ competitionId: "", roundId: "", status: "ASSIGNED" })).toBe(
      true,
    );
  });

  it("merges and scopes competition and round filter options", () => {
    const items = [
      sampleItem({
        competitionId: "c1",
        competitionName: "Beta Cup",
        roundId: "r1",
        roundName: "Vòng 1",
      }),
      sampleItem({
        competitionId: "c2",
        competitionName: "Alpha Cup",
        roundId: "r2",
        roundName: "Vòng Chung kết",
      }),
    ];
    const comps = mergeCompetitionOptions([], items);
    expect(comps.map((c) => c.name)).toEqual(["Alpha Cup", "Beta Cup"]);

    const rounds = mergeRoundOptions([], items);
    expect(rounds).toHaveLength(2);
    expect(scopeRoundOptions(rounds, "c1").map((r) => r.id)).toEqual(["r1"]);
    expect(scopeRoundOptions(rounds, "")).toHaveLength(2);
  });

  it("formats judging deadlines with urgency states", () => {
    const now = Date.parse("2026-12-20T00:00:00.000Z");
    expect(formatJudgingDeadline(null, "ASSIGNED", now)).toEqual({
      label: "Chưa đặt hạn",
      urgency: "none",
      urgencyLabel: null,
    });
    expect(formatJudgingDeadline("2026-12-19T23:59:00.000Z", "ASSIGNED", now).urgency).toBe(
      "overdue",
    );
    expect(formatJudgingDeadline("2026-12-20T12:00:00.000Z", "IN_PROGRESS", now).urgency).toBe(
      "soon",
    );
    expect(formatJudgingDeadline("2026-12-25T12:00:00.000Z", "ASSIGNED", now).urgency).toBe(
      "normal",
    );
    expect(formatJudgingDeadline("2026-12-19T00:00:00.000Z", "LOCKED", now).urgencyLabel).toBe(
      null,
    );
  });

  it("summarizes page items accurately", () => {
    const summary = summarizeAssignments([
      sampleItem({ assignmentStatus: "ASSIGNED", linkWarning: true }),
      sampleItem({ assignmentStatus: "IN_PROGRESS", linkWarning: false }),
      sampleItem({ assignmentStatus: "LOCKED", linkWarning: true }),
    ]);
    expect(summary).toEqual({
      total: 3,
      unassigned: 1,
      inProgress: 1,
      locked: 1,
      linkWarnings: 2,
    });
  });
});
