import { describe, expect, it } from "vitest";
import { compareJudgeConflictDeclarations } from "./conflict-declaration";

const faculty = { kind: "SAME_FACULTY", faculty: "Khoa CNTT", reason: "Quan hệ công tác" } as const;
const team = {
  kind: "SUPERVISOR",
  teamId: "0193b000-0000-7000-8000-abcdef000301",
  reason: "Hướng dẫn",
} as const;

describe("API-109 declaration set comparison", () => {
  it("ignores order, duplicates, missing/null scope, UUID case and exterior whitespace", () => {
    const result = compareJudgeConflictDeclarations(
      [faculty, team],
      [
        { ...team, teamId: team.teamId.toUpperCase(), faculty: null },
        { ...faculty, faculty: " Khoa CNTT ", reason: " Quan hệ công tác ", teamId: null },
        faculty,
      ],
    );
    expect(result).toMatchObject({ changed: false, facultyReviewChanged: false });
    expect(result.conflicts).toHaveLength(2);
  });

  it("does not infer faculty equivalence from case", () => {
    expect(
      compareJudgeConflictDeclarations([faculty], [{ ...faculty, faculty: "Khoa cntt" }]),
    ).toMatchObject({ changed: true, facultyReviewChanged: true });
  });

  it("recognizes new, changed and removed faculty declarations", () => {
    for (const [before, after] of [
      [[], [faculty]],
      [[faculty], [{ ...faculty, reason: "Lý do mới" }]],
      [[faculty], []],
    ] as const) {
      expect(compareJudgeConflictDeclarations(before, after)).toMatchObject({
        changed: true,
        facultyReviewChanged: true,
      });
    }
  });

  it("does not require faculty review for a team-only change", () => {
    expect(compareJudgeConflictDeclarations([], [team])).toMatchObject({
      changed: true,
      facultyReviewChanged: false,
    });
    expect(compareJudgeConflictDeclarations([], [])).toMatchObject({
      changed: false,
      facultyReviewChanged: false,
    });
  });
});
