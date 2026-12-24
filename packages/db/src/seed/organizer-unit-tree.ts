// Cây đơn vị Đoàn - Hội - CLB dùng tạm cho T-430, T-431, T-543. Chưa ghi vào CSDL vì đại diện Đoàn - Hội ĐHĐN
// chưa xác nhận danh sách. Nguồn duy nhất: organizer-unit-tree-mock.json.
import rawTree from "./organizer-unit-tree-mock.json" with { type: "json" };

import { REFERENCE_DATA } from "./reference-data";

export const UNIT_TREE_TYPES = [
  "YOUTH_UNION",
  "STUDENT_ASSOCIATION",
  "YOUTH_UNION_BRANCH",
  "STUDENT_ASSOC_BRANCH",
  "CLUB",
  "EQUIVALENT_UNIT",
] as const;
export type UnitTreeType = (typeof UNIT_TREE_TYPES)[number];

export interface OrganizerUnitNode {
  readonly key: string;
  readonly name: string;
  readonly unitType: UnitTreeType;
  /** null: đơn vị cấp ĐHĐN, không thuộc riêng trường nào. */
  readonly universityCode: string | null;
  readonly parentKey: string | null;
  /** null: mục giả định, chưa có nguồn công khai. */
  readonly sourceUrl: string | null;
}

export class OrganizerUnitTreeError extends Error {
  constructor(message: string) {
    super(`${message} Sửa packages/db/src/seed/organizer-unit-tree-mock.json.`);
    this.name = "OrganizerUnitTreeError";
  }
}

type RawRecord = Readonly<Record<string, unknown>>;

function readText(item: RawRecord, field: string, where: string): string {
  const value = item[field];
  if (typeof value !== "string" || value.trim() === "") {
    throw new OrganizerUnitTreeError(`${where}: "${field}" phải là chuỗi không rỗng.`);
  }
  return value;
}

function readNullableText(item: RawRecord, field: string, where: string): string | null {
  return item[field] === null ? null : readText(item, field, where);
}

function parseNode(input: unknown, index: number): OrganizerUnitNode {
  if (typeof input !== "object" || input === null) {
    throw new OrganizerUnitTreeError(`units[${index}] phải là object.`);
  }
  const item = input as RawRecord;
  const key = readText(item, "key", `units[${index}]`);
  const unitType = UNIT_TREE_TYPES.find((type) => type === item.unit_type);
  if (!unitType) throw new OrganizerUnitTreeError(`${key}: "unit_type" không hợp lệ.`);
  return {
    key,
    name: readText(item, "name", key),
    unitType,
    universityCode: readNullableText(item, "university_code", key),
    parentKey: readNullableText(item, "parent_key", key),
    sourceUrl: readNullableText(item, "source_url", key),
  };
}

/** CLB có từ trước ADR-55 còn thuộc Đoàn trường nên nhận cả hai nhánh. */
const PARENT_TYPES: Readonly<Record<UnitTreeType, readonly UnitTreeType[]>> = {
  YOUTH_UNION: ["YOUTH_UNION"],
  STUDENT_ASSOCIATION: ["STUDENT_ASSOCIATION"],
  YOUTH_UNION_BRANCH: ["YOUTH_UNION"],
  STUDENT_ASSOC_BRANCH: ["STUDENT_ASSOCIATION"],
  CLUB: ["STUDENT_ASSOCIATION", "YOUTH_UNION"],
  EQUIVALENT_UNIT: [],
};

function assertParent(node: OrganizerUnitNode, byKey: ReadonlyMap<string, OrganizerUnitNode>) {
  const isRootType = node.unitType === "EQUIVALENT_UNIT";
  const isSchoolBranch = !isRootType && node.unitType !== PARENT_TYPES[node.unitType][0];
  if (node.parentKey === null) {
    if (isSchoolBranch || (!isRootType && node.universityCode !== null)) {
      throw new OrganizerUnitTreeError(`${node.key}: thiếu đơn vị quản lý trực tiếp.`);
    }
    return;
  }
  const parent = byKey.get(node.parentKey);
  if (!parent) {
    throw new OrganizerUnitTreeError(`${node.key}: không tìm thấy cấp trên "${node.parentKey}".`);
  }
  if (parent.unitType !== "YOUTH_UNION" && parent.unitType !== "STUDENT_ASSOCIATION") {
    throw new OrganizerUnitTreeError(`${node.key}: chỉ Đoàn và Hội được làm cấp trên.`);
  }
  if (!PARENT_TYPES[node.unitType].includes(parent.unitType)) {
    throw new OrganizerUnitTreeError(`${node.key}: cấp trên không đúng nhánh Đoàn, Hội.`);
  }
  const isSameSchool = parent.universityCode === node.universityCode;
  if (
    isSchoolBranch
      ? !isSameSchool || node.universityCode === null
      : !isSameSchool && parent.universityCode !== null
  ) {
    throw new OrganizerUnitTreeError(`${node.key}: cấp trên không cùng trường.`);
  }
}

function assertNoCycle(node: OrganizerUnitNode, byKey: ReadonlyMap<string, OrganizerUnitNode>) {
  const seen = new Set<string>();
  for (let at: OrganizerUnitNode | undefined = node; at; at = byKey.get(at.parentKey ?? "")) {
    if (seen.has(at.key)) throw new OrganizerUnitTreeError(`${node.key}: cây bị vòng lặp.`);
    seen.add(at.key);
  }
}

/** Kiểm tra dữ liệu và trả về danh sách có cấp trên đứng trước cấp dưới, để ghi lần lượt vào CSDL. */
export function parseOrganizerUnitTree(
  input: { readonly units: readonly unknown[] },
  universityCodes: ReadonlySet<string>,
): readonly OrganizerUnitNode[] {
  const nodes = input.units.map(parseNode);
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  if (byKey.size !== nodes.length) throw new OrganizerUnitTreeError("Có key bị trùng.");
  for (const node of nodes) {
    if (node.universityCode !== null && !universityCodes.has(node.universityCode)) {
      throw new OrganizerUnitTreeError(`${node.key}: mã trường "${node.universityCode}" không có.`);
    }
    assertParent(node, byKey);
    assertNoCycle(node, byKey);
  }
  const depth = (node: OrganizerUnitNode): number => {
    const parent = node.parentKey === null ? undefined : byKey.get(node.parentKey);
    return parent ? depth(parent) + 1 : 0;
  };
  return nodes.toSorted((a, b) => depth(a) - depth(b));
}

export const MOCK_ORGANIZER_UNIT_TREE = parseOrganizerUnitTree(
  rawTree,
  new Set(REFERENCE_DATA.universities.map((university) => university.code)),
);
