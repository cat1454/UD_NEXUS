// Trạng thái định danh trên các trang đội (SC-08, SC-09), chạy được ở trình duyệt.
export const VERIFICATION_REJECTED_REASON = "VERIFICATION_REJECTED";

interface IdentityFields {
  readonly verificationStatus: string;
  readonly hasValidIdentity: boolean;
  readonly verificationRejected: boolean;
  readonly schoolEmail: string | null;
  readonly hasStudentCodeConsent: boolean;
}

interface IdentityOutcome {
  readonly verificationStatus: "DOMAIN_VERIFIED" | "UNVERIFIED";
  readonly schoolEmail?: string | null | undefined;
}

/**
 * Cập nhật sau khi khai báo hoặc xác minh. Người đã bị từ chối khai lại MSSV thì vẫn phải chờ Quản trị
 * viên xác minh lại; xác minh bằng email trường thì dùng được ngay.
 */
export function applyIdentityOutcome<T extends IdentityFields>(
  prev: T,
  outcome: IdentityOutcome,
): T {
  const isVerified = outcome.verificationStatus === "DOMAIN_VERIFIED";
  return {
    ...prev,
    verificationStatus: outcome.verificationStatus,
    verificationRejected: prev.verificationRejected && !isVerified,
    hasValidIdentity: isVerified || !prev.verificationRejected,
    schoolEmail: outcome.schoolEmail ?? prev.schoolEmail,
    hasStudentCodeConsent: isVerified ? prev.hasStudentCodeConsent : true,
  };
}

export const REJECTED_IDENTITY_COPY = {
  title: "Hồ sơ sinh viên của bạn bị từ chối xác minh",
  description:
    "Bạn chưa thể tạo hoặc vào đội. Xác minh bằng email trường để dùng ngay, hoặc sửa trường và MSSV rồi chờ Ban tổ chức hoặc Quản trị viên xác minh lại.",
  saved:
    "Đã lưu Trường thành viên và MSSV. Bạn tạo hoặc vào đội được sau khi Ban tổ chức hoặc Quản trị viên xác minh lại.",
} as const;

/** Lỗi 403 do hồ sơ bị từ chối, khác với chưa khai báo: mở lại hộp khai báo không giải quyết được ngay. */
export function isVerificationRejectedError(error: {
  readonly errorCode: string;
  readonly details: Record<string, unknown> | undefined;
}): boolean {
  return (
    error.errorCode === "STUDENT_IDENTITY_REQUIRED" &&
    error.details?.reason === VERIFICATION_REJECTED_REASON
  );
}
