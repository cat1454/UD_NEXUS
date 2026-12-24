// Quy tắc cây đơn vị tổ chức (B10, N14, ADR-44, ADR-55, T-543). Hàm thuần; nơi gọi tự khóa và đọc CSDL.
import { ApiError } from "../api/errors";

export const ORGANIZER_UNIT_TYPES = [
  "CLUB",
  "YOUTH_UNION",
  "STUDENT_ASSOCIATION",
  "FACULTY",
  "UNIVERSITY",
  "YOUTH_UNION_BRANCH",
  "STUDENT_ASSOC_BRANCH",
  "EQUIVALENT_UNIT",
] as const;
export type OrganizerUnitType = (typeof ORGANIZER_UNIT_TYPES)[number];

/** Hai nhánh quản lý ngang cấp. Chỉ hai loại này làm cấp trên và có đơn vị cấp ĐHĐN. */
export const MANAGING_UNIT_TYPES = ["YOUTH_UNION", "STUDENT_ASSOCIATION"] as const;

export interface UnitScope {
  readonly unitType: string;
  /** `null`: đơn vị cấp ĐHĐN, không thuộc riêng trường nào. */
  readonly universityId: string | null;
}

export interface ParentUnit extends UnitScope {
  readonly status: string;
}

export interface UnitUniversity {
  readonly id: string | null;
  readonly code: string;
  readonly name: string;
}

const UDN_SCOPE: UnitUniversity = { id: null, code: "UDN", name: "Đại học Đà Nẵng" };

/** Trường hiển thị của đơn vị; đơn vị cấp ĐHĐN hiện "Đại học Đà Nẵng" với `id` là `null`. */
export function unitUniversity(university: UnitUniversity | null): UnitUniversity {
  return university ?? UDN_SCOPE;
}

/** Quản trị ĐHĐN cấp trực tiếp, `APPROVED` ngay (ADR-55). */
export const GRANTABLE_UNIT_TYPES = [
  "YOUTH_UNION",
  "STUDENT_ASSOCIATION",
  "EQUIVALENT_UNIT",
] as const;

export function isManagingUnitType(unitType: string): boolean {
  return MANAGING_UNIT_TYPES.some((type) => type === unitType);
}

type ManagingUnitType = (typeof MANAGING_UNIT_TYPES)[number];

/** Loại cấp trên của từng loại đơn vị. Loại không có ở đây thì không có cấp trên. */
const PARENT_UNIT_TYPE: Readonly<Partial<Record<string, ManagingUnitType>>> = {
  YOUTH_UNION: "YOUTH_UNION",
  STUDENT_ASSOCIATION: "STUDENT_ASSOCIATION",
  YOUTH_UNION_BRANCH: "YOUTH_UNION",
  STUDENT_ASSOC_BRANCH: "STUDENT_ASSOCIATION",
  CLUB: "STUDENT_ASSOCIATION",
};

export function parentUnitTypeOf(unitType: string): ManagingUnitType | null {
  return PARENT_UNIT_TYPE[unitType] ?? null;
}

function invalidField(field: string, message: string): never {
  throw new ApiError("VALIDATION_ERROR", {
    hint: message,
    details: { fields: [{ location: "body", field, message }] },
  });
}

/** Chỉ Đoàn, Hội Sinh viên và Ban/Đơn vị tương đương được bỏ trống trường. */
export function assertUnitScope(unit: UnitScope): void {
  const canBeUdnLevel = isManagingUnitType(unit.unitType) || unit.unitType === "EQUIVALENT_UNIT";
  if (unit.universityId === null && !canBeUdnLevel)
    invalidField("universityId", "Chọn trường. Loại đơn vị này phải thuộc một trường.");
}

const BRANCH_NAME: Readonly<Record<ManagingUnitType, string>> = {
  YOUTH_UNION: "Đoàn",
  STUDENT_ASSOCIATION: "Hội Sinh viên",
};

/**
 * Liên chi Đoàn thuộc Đoàn trường; Liên chi Hội và CLB thuộc Hội trường, cùng trường. Đoàn và Hội chỉ có
 * cấp trên cùng nhánh, cùng trường hoặc cấp ĐHĐN. Loại khác không có cấp trên. Vòng lặp do nơi ghi kiểm
 * trên CSDL.
 */
export function assertParentUnit(unit: UnitScope, parent: ParentUnit): void {
  const field = "parentUnitId";
  const parentType = parentUnitTypeOf(unit.unitType);
  if (parentType === null)
    invalidField(field, "Loại đơn vị này không có đơn vị quản lý trực tiếp.");
  if (parent.unitType !== parentType)
    invalidField(field, `Đơn vị quản lý trực tiếp phải là ${BRANCH_NAME[parentType]}.`);
  const isSameSchool = parent.universityId === unit.universityId;
  const isAllowedSchool = isManagingUnitType(unit.unitType)
    ? isSameSchool || parent.universityId === null
    : isSameSchool && unit.universityId !== null;
  if (!isAllowedSchool) invalidField(field, "Đơn vị quản lý phải thuộc cùng trường.");
  if (parent.status !== "APPROVED")
    throw new ApiError("CONFLICT", {
      message: "Đơn vị quản lý chưa được duyệt.",
      hint: "Chọn một đơn vị quản lý đã được duyệt.",
    });
}

/** Quá số ngày này kể từ lần gửi gần nhất, Quản trị ĐHĐN duyệt thay đơn vị quản lý trực tiếp. */
export const PARENT_REVIEW_DAYS = 7;
const DAY_MS = 86_400_000;

/** Đúng 7 ngày vẫn thuộc hạn của đơn vị quản lý trực tiếp. */
export function isUnitReviewOverdue(submittedAt: Date, now: Date): boolean {
  return now.getTime() - submittedAt.getTime() > PARENT_REVIEW_DAYS * DAY_MS;
}
