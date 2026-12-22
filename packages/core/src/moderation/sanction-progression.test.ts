import { describe, expect, it } from "vitest";

import { nextModerationSanctionLevel } from "./sanction-progression";

describe("nextModerationSanctionLevel", () => {
  it.each([
    [0, "WARNING"],
    [1, "ANON_RESTRICT_7D"],
    [2, "ACCOUNT_LOCK"],
    [3, "ACCOUNT_LOCK"],
    [100, "ACCOUNT_LOCK"],
  ] as const)("maps %i prior confirmed violations to %s", (count, expected) => {
    expect(nextModerationSanctionLevel(count)).toBe(expected);
  });

  it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1])("rejects invalid history count %s", (count) => {
    expect(() => nextModerationSanctionLevel(count)).toThrow(RangeError);
  });
});
