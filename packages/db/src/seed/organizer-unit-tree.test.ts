import { describe, expect, it } from "vitest";

import { MOCK_ORGANIZER_UNIT_TREE, parseOrganizerUnitTree } from "./organizer-unit-tree";

const CODES = new Set(["DUT", "DUE"]);
const unit = (key: string, patch: Record<string, unknown> = {}) => ({
  key,
  name: key,
  unit_type: "YOUTH_UNION",
  university_code: null,
  parent_key: null,
  source_url: null,
  ...patch,
});
const root = unit("doan");
const school = unit("dut-doan", { university_code: "DUT", parent_key: "doan" });
const club = unit("clb", { unit_type: "CLUB", university_code: "DUT", parent_key: "dut-doan" });
const parse = (...units: unknown[]) => parseOrganizerUnitTree({ units }, CODES);

describe("parseOrganizerUnitTree", () => {
  it("xếp cấp trên trước cấp dưới dù JSON để ngược thứ tự", () => {
    expect(parse(club, school, root).map((node) => node.key)).toEqual(["doan", "dut-doan", "clb"]);
  });

  it.each([
    ["key trùng", [root, root], /trùng/],
    ["mã trường lạ", [root, { ...school, university_code: "XYZ" }], /XYZ/],
    ["loại đơn vị lạ", [{ ...root, unit_type: "FACULTY" }], /unit_type/],
    ["cấp trên không tồn tại", [school], /không tìm thấy cấp trên/],
    ["CLB thiếu đơn vị quản lý", [{ ...club, parent_key: null }], /thiếu đơn vị quản lý/],
    [
      "CLB làm cấp trên",
      [root, school, club, { ...club, key: "clb2", parent_key: "clb" }],
      /chỉ Đoàn và Hội/,
    ],
    [
      "CLB khác trường với cấp trên",
      [root, school, { ...club, university_code: "DUE" }],
      /cùng trường/,
    ],
    ["CLB thuộc thẳng cấp ĐHĐN", [root, { ...club, parent_key: "doan" }], /cùng trường/],
    ["Hội nằm dưới Đoàn", [root, { ...school, unit_type: "STUDENT_ASSOCIATION" }], /đúng nhánh/],
    [
      "Liên chi Hội nằm dưới Đoàn trường",
      [root, school, { ...club, unit_type: "STUDENT_ASSOC_BRANCH" }],
      /đúng nhánh/,
    ],
    [
      "Ban/Đơn vị tương đương có cấp trên",
      [root, unit("ban", { unit_type: "EQUIVALENT_UNIT", parent_key: "doan" })],
      /đúng nhánh/,
    ],
    ["vòng lặp", [unit("a", { parent_key: "b" }), unit("b", { parent_key: "a" })], /vòng lặp/],
  ])("báo lỗi khi %s", (_name, units, message) => {
    expect(() => parse(...units)).toThrow(message);
  });
});

describe("MOCK_ORGANIZER_UNIT_TREE", () => {
  it("có ba đơn vị mức 2: Đoàn, Hội và Ban/Đơn vị tương đương", () => {
    const roots = MOCK_ORGANIZER_UNIT_TREE.filter((node) => node.parentKey === null);
    expect(roots.map((node) => node.key)).toEqual(["udn-doan", "udn-hoi", "udn-ban-mau"]);
  });

  it("có Liên chi Đoàn và Liên chi Hội để thao tác thử", () => {
    const types = new Set(MOCK_ORGANIZER_UNIT_TREE.map((node) => node.unitType));
    expect(types).toContain("YOUTH_UNION_BRANCH");
    expect(types).toContain("STUDENT_ASSOC_BRANCH");
  });

  it("mỗi trường có dữ liệu đều đủ Đoàn, Hội và ít nhất một CLB để thao tác thử", () => {
    const codes = new Set(MOCK_ORGANIZER_UNIT_TREE.flatMap((node) => node.universityCode ?? []));
    expect(codes.size).toBe(8);
    for (const code of codes) {
      const types = new Set(
        MOCK_ORGANIZER_UNIT_TREE.filter((node) => node.universityCode === code).map(
          (node) => node.unitType,
        ),
      );
      expect(types.size, code).toBeGreaterThanOrEqual(3);
    }
  });
});
