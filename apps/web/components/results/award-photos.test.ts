import { describe, expect, it } from "vitest";

import { sortByMedal } from "./award-photos";

describe("sortByMedal", () => {
  it("xếp hạng cao trước, giải cũ chưa lưu hạng thì suy từ tên giải", () => {
    const item = (teamName: string, awardTitle: string, medal: "GOLD" | null = null) => ({
      resultId: teamName,
      teamName,
      awardTitle,
      medal,
      photoUrl: null,
    });
    const sorted = sortByMedal([
      item("A", "Giải Triển vọng"),
      item("B", "Giải Ba"),
      item("C", "Giải Nhì"),
      item("D", "Giải đặc biệt", "GOLD"),
    ]);
    expect(sorted.map(({ teamName }) => teamName)).toEqual(["D", "C", "B", "A"]);
  });
});
