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
}) {
  const hasMaterial = input.linkCheckStatuses.length > 0 || input.fileScanStatuses.length > 0;
  const checks: PreflightCheck[] = [
    {
      key: "TEAM_SIZE",
      ok: input.eligibility.teamSizeOk,
      severity: "BLOCKING",
      message: "Quy mô đội thi.",
      hint: "Điều chỉnh sĩ số theo thể lệ cuộc thi.",
    },
    {
      key: "INTER_SCHOOL",
      ok: input.eligibility.interSchoolOk,
      severity: "BLOCKING",
      message: "Số trường khác nhau trong đội.",
      hint: "Bổ sung thành viên từ trường khác theo thể lệ cuộc thi.",
    },
    {
      key: "FILE_FORMAT",
      // CSDL ràng buộc MIME và kích thước. Chỉ tệp đã quét sạch được nộp.
      ok: input.fileScanStatuses.every((status) => status === "CLEAN"),
      severity: "BLOCKING",
      message: "Định dạng và trạng thái quét của tệp đính kèm.",
      hint: "Chờ quét xong hoặc thay tệp không an toàn bằng PDF, PPTX, PNG hoặc JPEG hợp lệ.",
    },
    {
      key: "LINK_PUBLIC",
      ok: hasMaterial && input.linkCheckStatuses.every((status) => status === "PUBLIC_OK"),
      severity: "BLOCKING",
      message: hasMaterial
        ? "Quyền truy cập công khai của các liên kết."
        : "Hồ sơ chưa có tài liệu dự thi.",
      hint: hasMaterial
        ? "Mở quyền xem công khai hoặc thay liên kết bằng đường dẫn HTTPS hợp lệ."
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
