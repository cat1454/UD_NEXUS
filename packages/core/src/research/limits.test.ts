import { describe, expect, it } from "vitest";

import { isAdvisorAtCapacity, isResearchTeamFull } from "./limits";

describe("giới hạn đề tài NCKH (QĐ 3226/QĐ-ĐHĐN)", () => {
  it.each([
    [0, false],
    [1, false],
    [2, true],
    [3, true],
  ])("GVHD đang hướng dẫn %i đề tài, tối đa 2: đủ chỗ = %s", (count, expected) => {
    expect(isAdvisorAtCapacity(count, 2)).toBe(expected);
  });

  it.each([
    [0, false],
    [3, false],
    [4, true],
    [5, true],
  ])("đề tài có %i cộng sự và chủ nhiệm, tối đa 5: đủ người = %s", (accepted, expected) => {
    expect(isResearchTeamFull(accepted, 5)).toBe(expected);
  });
});
