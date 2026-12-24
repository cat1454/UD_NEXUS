// Quy tắc cấp huy hiệu xác thực khi đăng nhập OIDC (QT1, API-02, ADR-15).

export const VERIFICATION_STATUSES = [
  "DOMAIN_VERIFIED",
  "UNVERIFIED",
  "MANUALLY_VERIFIED",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

/** Tên miền khớp một dòng email_domains đang kích hoạt (của trường đang kích hoạt). */
export interface EmailDomainMatch {
  readonly universityId: string;
}

/** Trạng thái xác thực hiện có của tài khoản; `null` khi đăng nhập lần đầu. */
export interface CurrentIdentity {
  readonly verificationStatus: VerificationStatus;
  readonly universityId: string | null;
}

export interface OidcVerificationInput {
  /** Email do nhà cung cấp trả về, đã chuẩn hóa chữ thường. */
  readonly email: string;
  /** Claim `email_verified` của ID Token. */
  readonly emailVerified: boolean;
  readonly domainMatch: EmailDomainMatch | null;
  readonly current: CurrentIdentity | null;
  /** Email này đã là school_email của tài khoản khác (UNIQUE ux_users_school_email). */
  readonly schoolEmailTakenByOther: boolean;
}

export type OidcVerificationDenyReason =
  | "EMAIL_NOT_VERIFIED"
  | "DOMAIN_NOT_LISTED"
  | "ALREADY_VERIFIED"
  | "UNIVERSITY_MISMATCH"
  | "SCHOOL_EMAIL_TAKEN";

export type OidcVerificationDecision =
  | { readonly granted: true; readonly universityId: string; readonly schoolEmail: string }
  | { readonly granted: false; readonly reason: OidcVerificationDenyReason };

/** Tên miền (chữ thường) sau dấu @ cuối cùng; `null` nếu chuỗi không có tên miền. */
export function emailDomainOf(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at < 0) return null;
  const domain = email
    .slice(at + 1)
    .trim()
    .toLowerCase();
  return domain === "" ? null : domain;
}

/**
 * Quyết định có cấp `DOMAIN_VERIFIED`, trường và school_email cho tài khoản sau đăng nhập OIDC hay không.
 * Chỉ nâng tài khoản đang UNVERIFIED và không tự đổi trường đã khai báo: các trường hợp còn lại để
 * BTC/Admin đối chiếu (B12, A01). Vai trò hệ thống quyết định riêng ở `staff-access.ts` (ADR-57).
 */
export function decideOidcVerification(input: OidcVerificationInput): OidcVerificationDecision {
  if (!input.emailVerified) return deny("EMAIL_NOT_VERIFIED");
  if (input.domainMatch === null) return deny("DOMAIN_NOT_LISTED");

  const { current } = input;
  if (current !== null && current.verificationStatus !== "UNVERIFIED") {
    return deny("ALREADY_VERIFIED");
  }
  const { universityId } = input.domainMatch;
  const declaredUniversityId = current?.universityId ?? null;
  if (declaredUniversityId !== null && declaredUniversityId !== universityId) {
    return deny("UNIVERSITY_MISMATCH");
  }
  if (input.schoolEmailTakenByOther) return deny("SCHOOL_EMAIL_TAKEN");

  return { granted: true, universityId, schoolEmail: input.email };
}

function deny(reason: OidcVerificationDenyReason): OidcVerificationDecision {
  return { granted: false, reason };
}
