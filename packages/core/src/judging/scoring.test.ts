import { describe, expect, it } from "vitest";

import { calculateScoreAverage } from "./scoring";

describe("calculateScoreAverage", () => {
  it("averages criteria equally and rounds to two decimal places", () => {
    expect(calculateScoreAverage([8, 9, 8])).toBe("8.33");
    expect(calculateScoreAverage([8, 9, 9])).toBe("8.67");
    expect(calculateScoreAverage([8.1, 8.2, 8.3, 8.3])).toBe("8.23");
    expect(calculateScoreAverage([7, 8, 9, 10])).toBe("8.50");
  });

  it.each([
    { values: [1, 2] },
    { values: [1, 2, 3, 4, 5, 6] },
    { values: [1.55, 2, 3] },
    { values: [0, 2, 3] },
    { values: [2, 3, 11] },
  ])("rejects invalid rubric values $values", ({ values }) => {
    expect(() => calculateScoreAverage(values)).toThrow(RangeError);
  });
});
