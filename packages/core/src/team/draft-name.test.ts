import { describe, expect, it } from "vitest";

import { buildDraftTeamName } from "./draft-name";
import { TEAM_NAME_MAX_LENGTH } from "./rules";

const lengthOf = (value: string) => Array.from(value).length;

describe("buildDraftTeamName (T-161)", () => {
  it("giữ nguyên tên đề tài vừa đủ 120 ký tự", () => {
    const title = "ộ".repeat(TEAM_NAME_MAX_LENGTH);
    expect(buildDraftTeamName(title)).toBe(title);
  });

  it("rút gọn tên 121 ký tự còn 120 kèm dấu ba chấm", () => {
    const name = buildDraftTeamName("a".repeat(TEAM_NAME_MAX_LENGTH + 1));
    expect(name).toBe(`${"a".repeat(TEAM_NAME_MAX_LENGTH - 1)}…`);
  });

  it("thêm số khi trùng mà không cắt tên còn đủ chỗ", () => {
    expect(buildDraftTeamName("Quan trắc nước", 2)).toBe("Quan trắc nước (2)");
    expect(buildDraftTeamName("Quan trắc nước", 13)).toBe("Quan trắc nước (13)");
  });

  it.each([2, 10, 100])("vừa dài vừa trùng: hậu tố (%i) vẫn nằm trong 120 ký tự", (ordinal) => {
    const name = buildDraftTeamName("b".repeat(255), ordinal);
    expect(lengthOf(name)).toBe(TEAM_NAME_MAX_LENGTH);
    expect(name.endsWith(`b… (${ordinal})`)).toBe(true);
  });

  it("cắt cả tên đúng 120 ký tự khi phải thêm số", () => {
    const name = buildDraftTeamName("c".repeat(TEAM_NAME_MAX_LENGTH), 2);
    expect(name).toBe(`${"c".repeat(TEAM_NAME_MAX_LENGTH - 5)}… (2)`);
  });

  it("không để khoảng trắng trước dấu ba chấm và không cắt đôi ký tự ngoài BMP", () => {
    expect(buildDraftTeamName(`${"d".repeat(118)} ${"d".repeat(50)}`)).toBe(`${"d".repeat(118)}…`);
    expect(buildDraftTeamName("🌊".repeat(200))).toBe(`${"🌊".repeat(TEAM_NAME_MAX_LENGTH - 1)}…`);
  });

  it.each([0, -1, 1.5])("từ chối số thứ tự %s", (ordinal) => {
    expect(() => buildDraftTeamName("Đề tài", ordinal)).toThrow(RangeError);
  });
});
