// Tài khoản mẫu cho máy cá nhân, CI và staging (T-011). Không seed vào production.
// Đăng nhập giả lập ở T-014 chọn tài khoản theo `providerSubject` (`seed:<key>`), không cần Google.
//
// users.system_role chỉ có STUDENT, STAFF, ADMIN (01-phan-tich-yeu-cau, mục 10). BTC, Giám khảo và
// Cố vấn là vai trò theo phạm vi: tài khoản STAFF ở đây được gắn vào organizer_members (T-016),
// judge_assignments (T-023) và mentor_slots khi các bảng đó có.
//
// Email cá nhân dùng example.com (tên miền dành riêng cho ví dụ, RFC 2606). Email trường dùng tiền tố
// "seed." trên tên miền thật vì luồng xác minh QT1 cần tên miền có trong email_domains.

export const SYSTEM_ROLES = ["STUDENT", "STAFF", "ADMIN"] as const;
export const VERIFICATION_STATUSES = [
  "DOMAIN_VERIFIED",
  "UNVERIFIED",
  "MANUALLY_VERIFIED",
] as const;
export const ACCOUNT_STATUSES = ["ACTIVE", "ANON_RESTRICTED", "SUSPENDED"] as const;

export type SystemRole = (typeof SYSTEM_ROLES)[number];
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];
/** Vai trò người dùng sẽ đóng trong kịch bản thử, kể cả vai trò theo phạm vi. */
export type DemoPersona = "ADMIN" | "BTC" | "JUDGE" | "MENTOR" | "STUDENT";

export interface DemoAccount {
  readonly key: string;
  readonly persona: DemoPersona;
  readonly email: string;
  /** Email trường đã xác minh bằng OTP cho tài khoản dùng email cá nhân (ADR-15). */
  readonly schoolEmail?: string;
  readonly fullName: string;
  readonly providerSubject: string;
  readonly systemRole: SystemRole;
  readonly universityCode?: string;
  readonly studentCode?: string;
  readonly verificationStatus: VerificationStatus;
  /** `key` của Admin đã xác minh thủ công (A01, B12). */
  readonly verifiedByKey?: string;
  readonly accountStatus: AccountStatus;
}

/** Phiên bản điều khoản tạm cho dữ liệu mẫu; phiên bản thật chốt ở màn hình chấp thuận (T-040). */
export const DEMO_CONSENT_POLICY_VERSION = "seed-2026.12";

/** Số ngày hạn chế ẩn danh theo QT11. */
export const ANON_RESTRICTION_DAYS = 7;

const ADMIN_KEY = "admin";

function account(
  fields: Omit<DemoAccount, "providerSubject" | "accountStatus"> &
    Partial<Pick<DemoAccount, "accountStatus">>,
): DemoAccount {
  return { accountStatus: "ACTIVE", providerSubject: `seed:${fields.key}`, ...fields };
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  account({
    key: ADMIN_KEY,
    persona: "ADMIN",
    email: "seed.admin@dut.udn.vn",
    fullName: "Quản trị viên Mẫu",
    systemRole: "ADMIN",
    universityCode: "DUT",
    verificationStatus: "DOMAIN_VERIFIED",
  }),
  account({
    key: "btc",
    persona: "BTC",
    email: "seed.btc@due.edu.vn",
    fullName: "Cán bộ BTC Mẫu",
    systemRole: "STAFF",
    universityCode: "DUE",
    verificationStatus: "MANUALLY_VERIFIED",
    verifiedByKey: ADMIN_KEY,
  }),
  account({
    key: "giam-khao",
    persona: "JUDGE",
    email: "seed.giamkhao@ute.udn.vn",
    fullName: "Giám khảo Mẫu",
    systemRole: "STAFF",
    universityCode: "UTE",
    verificationStatus: "MANUALLY_VERIFIED",
    verifiedByKey: ADMIN_KEY,
  }),
  account({
    key: "co-van",
    persona: "MENTOR",
    email: "seed.covan@ufl.udn.vn",
    fullName: "Cố vấn Mẫu",
    systemRole: "STAFF",
    universityCode: "UFLS",
    verificationStatus: "MANUALLY_VERIFIED",
    verifiedByKey: ADMIN_KEY,
  }),
  account({
    key: "sv-dut",
    persona: "STUDENT",
    email: "seed.sv.dut@sv1.dut.udn.vn",
    fullName: "Sinh viên Bách khoa Mẫu",
    systemRole: "STUDENT",
    universityCode: "DUT",
    studentCode: "102230001",
    verificationStatus: "DOMAIN_VERIFIED",
  }),
  account({
    key: "sv-vku",
    persona: "STUDENT",
    email: "seed.sv.vku@vku.udn.vn",
    fullName: "Sinh viên Việt - Hàn Mẫu",
    systemRole: "STUDENT",
    universityCode: "VKU",
    studentCode: "23IT001",
    verificationStatus: "DOMAIN_VERIFIED",
  }),
  account({
    key: "sv-otp",
    persona: "STUDENT",
    email: "seed.sv.otp@example.com",
    schoolEmail: "seed.sv.otp@sv.ute.udn.vn",
    fullName: "Sinh viên Xác minh OTP Mẫu",
    systemRole: "STUDENT",
    universityCode: "UTE",
    verificationStatus: "DOMAIN_VERIFIED",
  }),
  account({
    key: "sv-chua-xac-minh",
    persona: "STUDENT",
    email: "seed.sv.chuaxacminh@example.com",
    fullName: "Sinh viên Chưa Xác minh Mẫu",
    systemRole: "STUDENT",
    universityCode: "UED",
    studentCode: "3120230001",
    verificationStatus: "UNVERIFIED",
  }),
  account({
    key: "sv-xac-minh-thu-cong",
    persona: "STUDENT",
    email: "seed.sv.thucong@example.com",
    fullName: "Sinh viên Xác minh Thủ công Mẫu",
    systemRole: "STUDENT",
    universityCode: "SMP",
    studentCode: "SMP230001",
    verificationStatus: "MANUALLY_VERIFIED",
    verifiedByKey: ADMIN_KEY,
  }),
  account({
    key: "sv-han-che-an-danh",
    persona: "STUDENT",
    email: "seed.sv.hanche@sv1.dut.udn.vn",
    fullName: "Sinh viên Hạn chế Ẩn danh Mẫu",
    systemRole: "STUDENT",
    universityCode: "DUT",
    verificationStatus: "DOMAIN_VERIFIED",
    accountStatus: "ANON_RESTRICTED",
  }),
  account({
    key: "sv-bi-khoa",
    persona: "STUDENT",
    email: "seed.sv.bikhoa@due.udn.vn",
    fullName: "Sinh viên Bị khóa Mẫu",
    systemRole: "STUDENT",
    universityCode: "DUE",
    verificationStatus: "DOMAIN_VERIFIED",
    accountStatus: "SUSPENDED",
  }),
];

/** Địa chỉ email dùng để xác minh tên miền trường: email trường nếu có, nếu không là email đăng nhập. */
export function verifiedAddress(account: Pick<DemoAccount, "email" | "schoolEmail">): string {
  return account.schoolEmail ?? account.email;
}
