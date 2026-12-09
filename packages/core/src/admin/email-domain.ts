// Quy tắc quản trị tên miền thư điện tử ĐHĐN (A02, QT1, QT12, ADR-13, ADR-15, ADR-22).
import { z } from "zod";

export const EMAIL_DOMAIN_ACCOUNT_TYPES = ["STUDENT", "STAFF"] as const;
export type EmailDomainAccountType = (typeof EMAIL_DOMAIN_ACCOUNT_TYPES)[number];

export const EMAIL_DOMAIN_PROVIDERS = ["GOOGLE", "MICROSOFT"] as const;
export type EmailDomainProvider = (typeof EMAIL_DOMAIN_PROVIDERS)[number];

export const EMAIL_DOMAIN_AUDIT_ACTIONS = [
  "EMAIL_DOMAIN_CREATED",
  "EMAIL_DOMAIN_UPDATED",
  "EMAIL_DOMAIN_DEACTIVATED",
] as const;
export type EmailDomainAuditAction = (typeof EMAIL_DOMAIN_AUDIT_ACTIONS)[number];

/** Giới hạn chiều dài tên miền theo RFC 1035 (nhỏ hơn cột VARCHAR(255) trong CSDL). */
export const EMAIL_DOMAIN_MAX_LENGTH = 253;
export const TENANT_ID_MAX_LENGTH = 64;

const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD_LABEL_PATTERN = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/;
const TENANT_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

/**
 * Hộp thư miễn phí/công cộng và đuôi tên miền cấp 2 dùng chung bị chặn tuyệt đối khỏi
 * `email_domains` (ADR-22): Google trả `email_verified = true` cho mọi tài khoản Gmail/Workspace,
 * nên nếu thêm nhầm `gmail.com` hoặc đuôi chung `edu.vn` thì người ngoài ĐHĐN sẽ nhận huy hiệu.
 */
export const PUBLIC_CONSUMER_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "outlook.com.vn",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "yahoo.com.vn",
  "icloud.com",
  "me.com",
  "mac.com",
  "proton.me",
  "protonmail.com",
  "yandex.com",
  "zoho.com",
  "aol.com",
  "gmx.com",
  "mail.com",
]);

/** Đuôi phân cấp quốc gia dùng chung không thuộc riêng một trường thành viên. */
export const SHARED_REGISTRY_SUFFIX_DOMAINS: ReadonlySet<string> = new Set([
  "edu.vn",
  "gov.vn",
  "com.vn",
  "org.vn",
  "net.vn",
  "ac.vn",
  "int.vn",
  "info.vn",
  "name.vn",
  "pro.vn",
  "health.vn",
  "biz.vn",
]);

/**
 * Chuẩn hóa chuỗi tên miền do quản trị viên nhập: cắt khoảng trắng hai đầu, bỏ tối đa một dấu `@`
 * đứng đầu (ví dụ `@SV1.DUT.UDN.VN` -> `sv1.dut.udn.vn`) và đổi sang chữ thường.
 */
export function normalizeEmailDomain(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.startsWith("@") && !trimmed.slice(1).includes("@")) {
    return trimmed.slice(1);
  }
  return trimmed;
}

/** Kiểm tra cú pháp tên miền theo RFC 1035/1123 (ít nhất 2 nhãn, không nhận địa chỉ email hay IP). */
export function isValidEmailDomainSyntax(domain: string): boolean {
  if (domain.length === 0 || domain.length > EMAIL_DOMAIN_MAX_LENGTH) return false;
  if (domain !== domain.toLowerCase()) return false;
  if (domain.includes("@")) return false;

  const labels = domain.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!DOMAIN_LABEL_PATTERN.test(label)) return false;
  }
  const tld = labels[labels.length - 1];
  return tld !== undefined && TLD_LABEL_PATTERN.test(tld);
}

/**
 * Tên miền thuộc nhóm hộp thư cá nhân công cộng (kể cả tên miền con) hoặc đuôi cấp 2 dùng chung
 * không được phép cấp huy hiệu trường (ADR-22).
 */
export function isPublicConsumerEmailDomain(domain: string): boolean {
  const lower = domain.toLowerCase();
  if (SHARED_REGISTRY_SUFFIX_DOMAINS.has(lower)) return true;
  if (PUBLIC_CONSUMER_EMAIL_DOMAINS.has(lower)) return true;
  for (const blocked of PUBLIC_CONSUMER_EMAIL_DOMAINS) {
    if (lower.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

/**
 * Lược đồ Zod kiểm tra và chuẩn hóa tên miền trường thành viên cho API-121.
 * Trả chuỗi chữ thường không có `@` ở đầu để khớp ràng buộc `domain = LOWER(domain)` của CSDL.
 */
export const emailDomainNameSchema = z
  .string()
  .trim()
  .min(1, "Tên miền không được để trống.")
  .max(EMAIL_DOMAIN_MAX_LENGTH + 1, `Tên miền tối đa ${EMAIL_DOMAIN_MAX_LENGTH} ký tự.`)
  .transform(normalizeEmailDomain)
  .superRefine((domain, ctx) => {
    if (domain.length > EMAIL_DOMAIN_MAX_LENGTH) {
      ctx.addIssue({
        code: "custom",
        message: `Tên miền tối đa ${EMAIL_DOMAIN_MAX_LENGTH} ký tự.`,
      });
      return;
    }
    if (domain.includes("@")) {
      ctx.addIssue({
        code: "custom",
        message: "Chỉ nhập tên miền (ví dụ sv1.dut.udn.vn), không nhập địa chỉ email đầy đủ.",
      });
      return;
    }
    if (!isValidEmailDomainSyntax(domain)) {
      ctx.addIssue({
        code: "custom",
        message: "Tên miền không đúng định dạng chuẩn (ví dụ sv1.dut.udn.vn).",
      });
      return;
    }
    if (isPublicConsumerEmailDomain(domain)) {
      ctx.addIssue({
        code: "custom",
        message:
          "Không được thêm tên miền hộp thư công cộng hoặc đuôi dùng chung vào danh sách trường thành viên (QT1).",
      });
    }
  });

/**
 * Chuẩn hóa `tenantId` dự phòng cho OIDC Microsoft 365 sau v1.0:
 * `null` hoặc chuỗi chỉ gồm khoảng trắng được gom về `null`.
 */
export function normalizeTenantId(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}

/** Lược đồ Zod cho `tenantId` tùy chọn (Entra ID tenant UUID hoặc tên miền tenant, tối đa 64 ký tự). */
export const tenantIdSchema = z
  .union([
    z.string().trim().max(TENANT_ID_MAX_LENGTH, `Mã tenant tối đa ${TENANT_ID_MAX_LENGTH} ký tự.`),
    z.null(),
  ])
  .transform((value) => normalizeTenantId(value))
  .refine((value) => value === null || TENANT_ID_PATTERN.test(value), {
    message: "Mã tenant chỉ gồm chữ cái, chữ số, dấu chấm, gạch ngang hoặc gạch dưới.",
  });

export interface EmailDomainRuleRecord {
  readonly provider: EmailDomainProvider;
  readonly isActive: boolean;
  readonly universityIsActive: boolean;
}

/**
 * v1.0 chỉ đăng nhập qua Google OIDC (ADR-13, ADR-22): chỉ tên miền `GOOGLE` đang kích hoạt của
 * trường đang kích hoạt mới được cấp `DOMAIN_VERIFIED` tự động ngay ở callback OIDC.
 */
export function isEmailDomainActiveForGoogleOidc(record: EmailDomainRuleRecord): boolean {
  return record.isActive && record.universityIsActive && record.provider === "GOOGLE";
}

/**
 * Xác minh email trường bằng mã OTP 6 số (ADR-15): chấp nhận mọi tên miền đang kích hoạt của trường
 * đang kích hoạt, gồm cả `GOOGLE` và `MICROSOFT` (Microsoft 365).
 */
export function isEmailDomainActiveForOtp(record: EmailDomainRuleRecord): boolean {
  return record.isActive && record.universityIsActive;
}

export interface EmailDomainAuditSnapshot {
  readonly universityId: string;
  readonly domain: string;
  readonly accountType: EmailDomainAccountType;
  readonly provider: EmailDomainProvider;
  readonly tenantId: string | null;
  readonly isActive: boolean;
}

/**
 * Bản chụp tối thiểu hóa dữ liệu cho `audit_logs` (QT12, Q5): chỉ giữ ID và trạng thái cấu hình
 * của tên miền, không chứa PII hay thông tin phiên.
 */
export function toEmailDomainAuditSnapshot(
  record: EmailDomainAuditSnapshot,
): EmailDomainAuditSnapshot {
  return {
    universityId: record.universityId,
    domain: record.domain,
    accountType: record.accountType,
    provider: record.provider,
    tenantId: record.tenantId,
    isActive: record.isActive,
  };
}

/** Kiểm tra cấu hình tên miền có thực sự thay đổi trước khi ghi CSDL và `audit_logs`. */
export function hasEmailDomainSnapshotChanged(
  before: EmailDomainAuditSnapshot,
  after: EmailDomainAuditSnapshot,
): boolean {
  return (
    before.universityId !== after.universityId ||
    before.domain !== after.domain ||
    before.accountType !== after.accountType ||
    before.provider !== after.provider ||
    before.tenantId !== after.tenantId ||
    before.isActive !== after.isActive
  );
}

/** Chọn nhãn hành động kiểm toán khi cập nhật hoặc vô hiệu hóa tên miền ở API-122. */
export function decideEmailDomainUpdateAction(
  before: Pick<EmailDomainAuditSnapshot, "isActive">,
  after: Pick<EmailDomainAuditSnapshot, "isActive">,
): EmailDomainAuditAction {
  if (before.isActive && !after.isActive) return "EMAIL_DOMAIN_DEACTIVATED";
  return "EMAIL_DOMAIN_UPDATED";
}
