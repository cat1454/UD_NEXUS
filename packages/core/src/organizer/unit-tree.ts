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

export const PARENT_UNIT_REQUIRED = "Chọn đơn vị quản lý trực tiếp.";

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

/** Loại tự đăng ký được. Khoa, Trường chỉ còn ở dữ liệu cũ; đơn vị mới do Quản trị cấp (ADR-55). */
export const SELF_REGISTERED_UNIT_TYPES = [
  "CLUB",
  "STUDENT_ASSOC_BRANCH",
  "YOUTH_UNION_BRANCH",
  "STUDENT_ASSOCIATION",
  "YOUTH_UNION",
] as const;
export type SelfRegisteredUnitType = (typeof SELF_REGISTERED_UNIT_TYPES)[number];

export function isSelfRegisteredUnitType(unitType: string): unitType is SelfRegisteredUnitType {
  return SELF_REGISTERED_UNIT_TYPES.some((type) => type === unitType);
}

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

/** Đơn vị tự đăng ký phải có cấp trên trực tiếp, vì chỉ cấp trên mới duyệt hồ sơ (ADR-55). */
export function assertSelfRegistered(
  unitType: string,
  parentUnitId: string | null,
): asserts parentUnitId is string {
  if (!isSelfRegisteredUnitType(unitType))
    invalidField("unitType", "Loại đơn vị này do Quản trị viên Đại học Đà Nẵng cấp.");
  if (parentUnitId === null) invalidField("parentUnitId", PARENT_UNIT_REQUIRED);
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
/** Cấp trên chưa quyết định sau số ngày này thì hệ thống tự duyệt (ADR-55). */
export const UNIT_AUTO_APPROVE_DAYS = 15;
/** Nhắc Chủ trì cấp trên một lần khi hồ sơ còn từng này ngày. */
export const UNIT_REVIEW_REMINDER_DAYS = 3;
const DAY_MS = 86_400_000;

/** Đúng 15 ngày vẫn thuộc hạn của cấp trên; sau mốc này hệ thống tự duyệt. */
export function unitAutoApproveAt(submittedAt: Date): Date {
  return new Date(submittedAt.getTime() + UNIT_AUTO_APPROVE_DAYS * DAY_MS);
}

export function isUnitReviewOverdue(submittedAt: Date, now: Date): boolean {
  return now > unitAutoApproveAt(submittedAt);
}

/** Từ lúc còn đúng 3 ngày tới hết hạn. */
export function isUnitReviewReminderDue(submittedAt: Date, now: Date): boolean {
  const remindFrom = unitAutoApproveAt(submittedAt).getTime() - UNIT_REVIEW_REMINDER_DAYS * DAY_MS;
  return now.getTime() >= remindFrom && !isUnitReviewOverdue(submittedAt, now);
}

export interface PendingUnitReview {
  readonly status: string;
  readonly submittedAt: Date;
  readonly parent: { readonly suspendedAt: Date | null } | null;
}

/**
 * Hạn tự duyệt để hiện cho người dùng. `null` khi hồ sơ không ở diện tự duyệt: không còn chờ, chưa có
 * cấp trên, hoặc cấp trên đang tạm dừng.
 */
export function pendingUnitAutoApproveAt(unit: PendingUnitReview): Date | null {
  const isEligible =
    unit.status === "PENDING" && unit.parent !== null && unit.parent.suspendedAt === null;
  return isEligible ? unitAutoApproveAt(unit.submittedAt) : null;
}
