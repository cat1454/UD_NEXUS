import { expect, it } from "vitest";
import { selectionExceptions, validateCouncilSelection } from "./council";
const choices = ["ADVANCED", "ELIMINATED", "ADVANCED", "ELIMINATED"].map((outcome, i) => ({
  teamId: String(i),
  rank: i + 1,
  outcome,
}));
it("requires reasons only for inversions, retaining original ranks", () => {
  expect(selectionExceptions(choices)).toEqual(["1", "2"]);
  expect(() => validateCouncilSelection(choices, false, "  ")).toThrow();
  expect(validateCouncilSelection(choices, false, "Prototype")).toEqual(["1", "2"]);
  expect(validateCouncilSelection(choices.slice(0, 2), false)).toEqual([]);
  expect(choices[2]?.rank).toBe(3);
});
it("checks outcomes by round and prevents a dead end", () => {
  expect(() => validateCouncilSelection(choices, true, "reason")).toThrow();
  expect(() => validateCouncilSelection(choices.slice(3), false)).toThrow();
  expect(() =>
    validateCouncilSelection([{ teamId: "a", rank: 1, outcome: "AWARDED" }], false),
  ).toThrow();
  expect(validateCouncilSelection([{ teamId: "a", rank: 1, outcome: "AWARDED" }], true)).toEqual(
    [],
  );
});
