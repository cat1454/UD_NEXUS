import { describe, expect, it } from "vitest";

import { rankTeams, resolveRankedTies } from "./ranking";

const team = (teamId: string, ...scorecards: number[][]) => ({ teamId, scorecards });

describe("QT9 rankings", () => {
  it("ranks by overall mean before comparing higher priority criteria", () => {
    const ranked = rankTeams(3, [
      team("A", [10, 7, 7], [10, 7, 7]),
      team("B", [9, 9, 9], [9, 9, 9]),
    ]).flat();
    expect(ranked.map(({ teamId }) => teamId)).toEqual(["B", "A"]);
  });

  it("uses per-criterion means in priority order with different judge counts", () => {
    const ranked = rankTeams(3, [
      team("A", [8, 9, 7], [8, 9, 7]),
      team("B", [8, 7, 9], [8, 7, 9], [8, 7, 9]),
      team("C", [9, 6, 9], [9, 6, 9]),
    ]).flat();
    expect(ranked.map(({ teamId, rank }) => [teamId, rank])).toEqual([
      ["C", 1],
      ["A", 2],
      ["B", 3],
    ]);
  });

  it("uses source scores where rounding scorecards first would reverse the result", () => {
    const ranked = rankTeams(3, [
      team("B", [9, 9, 8], [9, 9, 8], [9, 9, 8]),
      team("A", [10, 8, 7], [10, 8, 7], [10, 9, 9]),
    ]).flat();
    expect(ranked.map(({ teamId, averageScore }) => [teamId, averageScore])).toEqual([
      ["A", 8.67],
      ["B", 8.67],
    ]);
  });

  it("keeps distinct ranks when exact overall means display the same score", () => {
    const ranked = rankTeams(5, [
      team("A", ...Array.from({ length: 2 }, () => [8, 8, 8, 8, 8])),
      team("B", ...Array.from({ length: 41 }, (_, i) => [i ? 8 : 9, 8, 8, 8, 8])),
    ]).flat();
    expect(ranked).toEqual([
      { teamId: "B", rank: 1, averageScore: 8, tieNeedsDecision: false },
      { teamId: "A", rank: 2, averageScore: 8, tieNeedsDecision: false },
    ]);
  });

  it("compares criterion means exactly even when rounding would make every criterion tie", () => {
    const ranked = rankTeams(3, [
      team("A", [8, 8, 8], [8, 8, 8]),
      team("B", ...Array.from({ length: 201 }, (_, i) => (i ? [8, 8, 8] : [9, 7, 8]))),
    ]).flat();
    expect(ranked.map(({ teamId, rank }) => [teamId, rank])).toEqual([
      ["B", 1],
      ["A", 2],
    ]);
  });

  it("leaves exact ties for an explicit council decision within the tied group", () => {
    const groups = rankTeams(3, [
      team("A", [7, 9, 8], [9, 7, 8]),
      team("B", [8, 8, 8], [8, 8, 8], [8, 8, 8]),
      team("C", [6, 6, 6], [6, 6, 6]),
    ]);
    expect(groups.flat().map(({ rank, tieNeedsDecision }) => [rank, tieNeedsDecision])).toEqual([
      [1, true],
      [1, true],
      [3, false],
    ]);
    const hintMatcher: unknown = expect.stringContaining("Các đội vẫn bằng điểm");
    expect(() => resolveRankedTies(groups, [])).toThrow(
      expect.objectContaining({
        errorCode: "VALIDATION_ERROR",
        hint: hintMatcher,
      }),
    );
    expect(() =>
      resolveRankedTies(groups, [
        { teamIds: ["A", "B"], orderedTeamIds: ["B", "C"], reason: "Lý do" },
      ]),
    ).toThrow(expect.objectContaining({ errorCode: "VALIDATION_ERROR" }));
    expect(
      resolveRankedTies(groups, [
        { teamIds: ["B", "A"], orderedTeamIds: ["B", "A"], reason: "Lý do" },
      ]).map(({ teamId, rank, tieBreakNote }) => [teamId, rank, tieBreakNote]),
    ).toEqual([
      ["B", 1, "Lý do"],
      ["A", 2, "Lý do"],
      ["C", 3, null],
    ]);
  });

  it.each([
    [[], []],
    [[8, 8, 8]],
    [
      [8, 8, 8],
      [8, 8],
    ],
  ])("rejects incomplete scorecards %j", (...cards) => {
    expect(() => rankTeams(3, [team("A", ...cards)])).toThrow(
      expect.objectContaining({ errorCode: "SCORING_INCOMPLETE" }),
    );
  });
});

it("ranks tenths by exact total then criterion priority", () => {
  const groups = rankTeams(3, [
    team("B", [8.1, 8.2, 8.3], [8.1, 8.2, 8.3]),
    team("A", [8.3, 8.2, 8.1], [8.3, 8.2, 8.1]),
  ]);
  expect(groups.flat().map((t) => [t.teamId, t.averageScore])).toEqual([
    ["A", 8.2],
    ["B", 8.2],
  ]);
});
