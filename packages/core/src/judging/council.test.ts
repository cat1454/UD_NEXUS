import { describe, expect, it } from "vitest";

import { selectionExceptions, validateCouncilSelection } from "./council";
import { rankTeams, resolveRankedTies } from "./ranking";
import type { CompetitionResultOutcome } from "./result-state-machine";

function choices(...outcomes: CompetitionResultOutcome[]) {
  return outcomes.map((outcome, i) => ({
    teamId: String.fromCharCode(65 + i),
    rank: i + 1,
    outcome,
  }));
}

function expectValidationError(action: () => void) {
  expect(action).toThrow(expect.objectContaining({ errorCode: "VALIDATION_ERROR" }));
}

describe("B08 council selection", () => {
  const swap = choices("ADVANCED", "ADVANCED", "ELIMINATED", "ADVANCED");

  it("accepts the top three without a reason", () => {
    const rows = choices("ADVANCED", "ADVANCED", "ADVANCED", "ELIMINATED");
    expect(validateCouncilSelection(rows, false)).toEqual([]);
  });

  it("reports both teams when fourth replaces third, regardless of request order", () => {
    expect(selectionExceptions(swap)).toEqual(["C", "D"]);
    expect(validateCouncilSelection([...swap].reverse(), false, "Pilot deployed")).toEqual([
      "C",
      "D",
    ]);
  });

  it("reports every participant in overlapping inversions once in rank order", () => {
    const rows = choices(
      "ADVANCED",
      "ELIMINATED",
      "ADVANCED",
      "ELIMINATED",
      "ADVANCED",
      "ELIMINATED",
    );
    expect(validateCouncilSelection(rows, false, "Pilot deployed")).toEqual(["B", "C", "D", "E"]);
    expect(selectionExceptions([...rows, ...rows].reverse())).toEqual(["B", "C", "D", "E"]);
  });

  it("only counts strictly lower selections across a tied boundary", () => {
    const rows = choices("ADVANCED", "ELIMINATED", "ADVANCED", "ELIMINATED");
    const tied = rows.map((row, i) => ({ ...row, rank: i < 2 ? 1 : 3 }));
    expect(selectionExceptions(tied)).toEqual(["B", "C"]);
  });

  it.each([undefined, null, "", " \n\t "])("rejects an exception with reason %j", (reason) => {
    expectValidationError(() => validateCouncilSelection(swap, false, reason));
  });

  it("requires advancement and prohibits awards in intermediate rounds", () => {
    expectValidationError(() => validateCouncilSelection(choices("ELIMINATED"), false));
    expectValidationError(() => validateCouncilSelection(choices("AWARDED", "ADVANCED"), false));
  });

  it("allows only awards and eliminations in the final, with the same exception rule", () => {
    expectValidationError(() => validateCouncilSelection(swap, true, "Pilot deployed"));
    expect(validateCouncilSelection(choices("AWARDED", "ELIMINATED"), true)).toEqual([]);
    const rows = choices("ELIMINATED", "AWARDED");
    expectValidationError(() => validateCouncilSelection(rows, true));
    expect(validateCouncilSelection(rows, true, "Pilot deployed")).toEqual(["A", "B"]);
  });

  it("uses rubric priority for equal totals and keeps scores and ranks unchanged", () => {
    const groups = rankTeams(3, [
      {
        teamId: "A",
        scorecards: [
          [7, 9, 8],
          [7, 9, 8],
        ],
      },
      {
        teamId: "B",
        scorecards: [
          [9, 7, 8],
          [9, 7, 8],
        ],
      },
    ]);
    const rows = resolveRankedTies(groups, []).map((row) => ({
      ...row,
      outcome: row.teamId === "A" ? "ADVANCED" : "ELIMINATED",
    }));
    const before = structuredClone(rows);
    expect(validateCouncilSelection(rows, false, "Pilot deployed")).toEqual(["B", "A"]);
    expect(rows).toEqual(before);
  });

  it("compares resolved ranks without using a tie decision as councilReason", () => {
    const groups = rankTeams(
      3,
      ["A", "B"].map((teamId) => ({
        teamId,
        scorecards: [
          [8, 8, 8],
          [8, 8, 8],
        ],
      })),
    );
    const rows = resolveRankedTies(groups, [
      { teamIds: ["A", "B"], orderedTeamIds: ["B", "A"], reason: "Better presentation" },
    ]).map((row) => ({ ...row, outcome: row.teamId === "A" ? "ADVANCED" : "ELIMINATED" }));
    expectValidationError(() => validateCouncilSelection(rows, false));
    expect(validateCouncilSelection(rows, false, "Pilot deployed")).toEqual(["B", "A"]);
  });
});
