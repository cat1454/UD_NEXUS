// Quy tắc cây đơn vị tổ chức (B10, N14, ADR-44, T-431). Hàm thuần; nơi gọi tự khóa và đọc CSDL.
import { ApiError } from "../api/errors";

export const ORGANIZER_UNIT_TYPES = [
  "CLUB",
  "YOUTH_UNION",
  "STUDENT_ASSOCIATION",
  "FACULTY",
  "UNIVERSITY",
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

export function isManagingUnitType(unitType: string): boolean {
  return MANAGING_UNIT_TYPES.some((type) => type === unitType);
}

function invalidField(field: string, message: string): never {
  throw new ApiError("VALIDATION_ERROR", {
    hint: message,
    details: { fields: [{ location: "body", field, message }] },
  });
}

/** Chỉ Đoàn và Hội Sinh viên được bỏ trống trường. */
export function assertUnitScope(unit: UnitScope): void {
  if (unit.universityId === null && !isManagingUnitType(unit.unitType))
    invalidField("universityId", "Chọn trường. Chỉ Đoàn và Hội Sinh viên có đơn vị cấp ĐHĐN.");
}

/**
 * CLB chọn Đoàn hoặc Hội của trường mình. Đoàn và Hội chỉ có cấp trên cùng nhánh, cùng trường hoặc cấp
 * ĐHĐN. Loại khác không có cấp trên và do Quản trị ĐHĐN duyệt. Vòng lặp do nơi ghi kiểm trên CSDL.
 */
export function assertParentUnit(unit: UnitScope, parent: ParentUnit): void {
  const field = "parentUnitId";
  const isClub = unit.unitType === "CLUB";
  if (!isClub && !isManagingUnitType(unit.unitType))
    invalidField(field, "Loại đơn vị này không có đơn vị quản lý trực tiếp.");
  if (!isManagingUnitType(parent.unitType))
    invalidField(field, "Đơn vị quản lý phải là Đoàn hoặc Hội Sinh viên.");
  if (!isClub && parent.unitType !== unit.unitType)
    invalidField(field, "Đoàn và Hội Sinh viên là hai nhánh riêng, chọn cấp trên cùng nhánh.");
  const isSameSchool = parent.universityId === unit.universityId;
  const isAllowedSchool = isClub
    ? isSameSchool && unit.universityId !== null
    : isSameSchool || parent.universityId === null;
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
