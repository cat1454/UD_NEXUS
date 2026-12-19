import { describe, expect, it } from "vitest";

import { canStageRoundResults } from "./result-stage-state";

describe("round result staging state", () => {
  const rounds = ["UPCOMING", "OPEN", "CLOSED", "JUDGING", "DONE"];
  const competitions = [
    "DRAFT",
    "PUBLISHED",
    "JUDGING",
    "RESULTS_STAGED",
    "RESULTS_PUBLISHED",
    "ARCHIVED",
  ];
  it.each([true, false])("allows only valid states for final=%s", (isFinalRound) => {
    const allowed = isFinalRound ? ["JUDGING", "RESULTS_STAGED"] : ["PUBLISHED", "JUDGING"];
    for (const round of rounds) {
      for (const competition of competitions) {
        expect(canStageRoundResults(round, competition, isFinalRound)).toBe(
          round === "JUDGING" && allowed.includes(competition),
        );
      }
    }
  });
});
