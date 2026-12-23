import { describe, expect, it } from "vitest";

import { RANKED_AWARD_TITLES, rankedAwardFromTitle } from "./award";
import { COMPETITION_RESULT_MEDALS } from "./result-state-machine";

describe("ranked award names (B08)", () => {
  it("recognizes every standard title as its own level", () => {
    for (const medal of COMPETITION_RESULT_MEDALS)
      expect(rankedAwardFromTitle(RANKED_AWARD_TITLES[medal])).toBe(medal);
  });

  it.each([
    ["  giải   NHẤT ", "GOLD"],
    ["Vàng", "GOLD"],
    ["Giải Nhì".normalize("NFD"), "SILVER"],
    ["Giải Đồng", "BRONZE"],
  ])("recognizes %j", (title, medal) => {
    expect(rankedAwardFromTitle(title)).toBe(medal);
  });

  it.each(["Giải Khuyến khích", "Giải Sáng tạo nhất", "Ba lô vàng", ""])(
    "treats %j as another award",
    (title) => {
      expect(rankedAwardFromTitle(title)).toBeNull();
    },
  );
});
