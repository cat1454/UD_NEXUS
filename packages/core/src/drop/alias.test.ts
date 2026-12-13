import { describe, expect, it } from "vitest";

import { DROP_ALIAS_ANIMALS, assignDropAliases } from "./alias";

describe("assignDropAliases", () => {
  it("ghép con vật với nhãn mảng, thành viên đội không đăng ký nhận nhãn Đồng đội", () => {
    const aliases = assignDropAliases(
      [{ axis: "TECH_DATA" }, { axis: null }, { axis: "BUSINESS_MODEL" }],
      42,
      "room-1",
    );

    expect(aliases[0]).toMatch(/ Công nghệ$/);
    expect(aliases[1]).toMatch(/ Đồng đội$/);
    expect(aliases[2]).toMatch(/ Kinh doanh$/);
  });

  it("hai người cùng mảng vẫn có bí danh khác nhau", () => {
    const aliases = assignDropAliases([{ axis: "TECH_DATA" }, { axis: "TECH_DATA" }], 7, "room-2");

    expect(new Set(aliases).size).toBe(2);
  });

  it("cùng hạt giống và cùng phòng cho cùng bí danh (Worker chạy lại)", () => {
    const subjects = [
      { axis: "PEOPLE_EXPERIENCE" as const },
      { axis: "OPERATIONS_POLICY" as const },
    ];

    expect(assignDropAliases(subjects, 123456n, "room-3")).toEqual(
      assignDropAliases(subjects, 123456n, "room-3"),
    );
  });

  it("phòng khác nhau thường nhận bộ con vật khác nhau", () => {
    const subjects = [{ axis: "TECH_DATA" as const }, { axis: "BUSINESS_MODEL" as const }];
    const distinct = new Set(
      Array.from({ length: 10 }, (_, i) => assignDropAliases(subjects, 1, `room-${i}`).join("|")),
    );

    expect(distinct.size).toBeGreaterThan(1);
  });

  it("không có bí danh nào vượt 40 ký tự (drop_participants.alias VARCHAR(40))", () => {
    const subjects = DROP_ALIAS_ANIMALS.map(() => ({ axis: "OPERATIONS_POLICY" as const }));

    for (const alias of assignDropAliases(subjects, 9, "room-4")) {
      expect(alias.length).toBeLessThanOrEqual(40);
    }
  });

  it("phòng đông hơn số con vật thì báo lỗi lập trình", () => {
    const subjects = Array.from({ length: DROP_ALIAS_ANIMALS.length + 1 }, () => ({ axis: null }));

    expect(() => assignDropAliases(subjects, 1, "room-5")).toThrow(RangeError);
  });
});
