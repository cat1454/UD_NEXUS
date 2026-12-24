// Quy tắc cấp vai trò Cán bộ, giảng viên theo email trường (QT1, ADR-57).

export const STAFF_ROLE_REQUEST_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type StaffRoleRequestStatus = (typeof STAFF_ROLE_REQUEST_STATUSES)[number];

/** SHARED: trường chỉ có một tên miền cho cả sinh viên và giảng viên nên email không nói lên vai trò. */
export type SchoolEmailAudience = "STAFF" | "STUDENT" | "SHARED";

export function schoolEmailAudience(input: {
  /** `email_domains.account_type` của tên miền đang xét. */
  readonly accountType: string;
  /** Trường có ít nhất một tên miền cán bộ đang kích hoạt. */
  readonly universityHasStaffDomain: boolean;
}): SchoolEmailAudience {
  if (input.accountType === "STAFF") return "STAFF";
  return input.universityHasStaffDomain ? "STUDENT" : "SHARED";
}

/**
 * Chỉ gọi đúng lúc tài khoản chuyển từ UNVERIFIED sang DOMAIN_VERIFIED. Sau thời điểm đó mọi thay đổi
 * phải qua Quản trị viên, để người đã bị thu hồi quyền không tự lấy lại. Không bao giờ cấp ADMIN.
 */
export function shouldGrantStaffOnVerification(input: {
  readonly accountType: string;
  readonly systemRole: string;
  readonly hasStudentWork: boolean;
}): boolean {
  return input.accountType === "STAFF" && input.systemRole === "STUDENT" && !input.hasStudentWork;
}
