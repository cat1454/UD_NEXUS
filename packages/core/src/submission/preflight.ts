import type { TeamEligibilityResult } from "../team/eligibility";

export const SUBMISSION_PREFLIGHT_KEYS = [
  "TEAM_SIZE",
  "INTER_SCHOOL",
  "FILE_FORMAT",
  "LINK_PUBLIC",
  "MEMBER_VERIFIED",
] as const;

interface PreflightCheck {
  key: (typeof SUBMISSION_PREFLIGHT_KEYS)[number];
  ok: boolean;
  severity: "BLOCKING" | "WARNING";
  message: string;
  hint: string;
}

export function evaluateSubmissionPreflight(input: {
  eligibility: TeamEligibilityResult;
  fileScanStatuses: readonly string[];
  linkCheckStatuses: readonly string[];
  memberVerificationStatuses: readonly string[];
  /** Chỉ kiểm tra mục liên trường khi cuộc thi yêu cầu minUniversities >= 2 (QT3, T-419). */
  requiresInterSchool?: boolean;
}) {
  const hasMaterial = input.linkCheckStatuses.length > 0 || input.fileScanStatuses.length > 0;
  const requiresInterSchool = input.requiresInterSchool ?? true;
  const checks: PreflightCheck[] = [
    {
      key: "TEAM_SIZE",
      ok: input.eligibility.teamSizeOk,
      severity: "BLOCKING",
      message: "Quy mô đội thi.",
      hint: "Điều chỉnh sĩ số theo thể lệ cuộc thi.",
    },
    ...(requiresInterSchool
      ? [
          {
            key: "INTER_SCHOOL" as const,
            ok: input.eligibility.interSchoolOk,
            severity: "BLOCKING" as const,
            message: "Số trường khác nhau trong đội.",
            hint: "Bổ sung thành viên từ trường khác theo thể lệ cuộc thi.",
          },
        ]
      : []),
    {
      key: "FILE_FORMAT",
      // CSDL ràng buộc MIME và kích thước. Chỉ tệp đã đạt kiểm tra an toàn được nộp.
      ok: input.fileScanStatuses.every((status) => status === "CLEAN"),
      severity: "BLOCKING",
      message: "Định dạng và kết quả kiểm tra an toàn của tệp đính kèm.",
      hint: "Chờ kiểm tra xong hoặc thay tệp không an toàn bằng PDF khác.",
    },
    {
      key: "LINK_PUBLIC",
      ok: hasMaterial && input.linkCheckStatuses.every((status) => status === "PUBLIC_OK"),
      severity: "BLOCKING",
      message: hasMaterial
        ? "Quyền truy cập công khai của các đường dẫn."
        : "Hồ sơ chưa có tài liệu dự thi.",
      hint: hasMaterial
        ? "Xem hướng dẫn bên cạnh từng đường dẫn chưa đạt."
        : "Thêm ít nhất một đường dẫn công khai tới tài liệu dự thi.",
    },
    {
      key: "MEMBER_VERIFIED",
      ok: input.memberVerificationStatuses.every(
        (status) => status === "DOMAIN_VERIFIED" || status === "MANUALLY_VERIFIED",
      ),
      severity: "WARNING",
      message: "Tình trạng xác minh của thành viên.",
      hint: "Nhắc thành viên chưa xác minh hoàn tất xác minh tài khoản.",
    },
  ];
  return { passed: checks.every(({ ok, severity }) => ok || severity === "WARNING"), checks };
}
