// Nhóm màu và nhãn tiếng Việt của huy hiệu trạng thái (design-system.md §6). Mỗi nhóm nghĩa một màu,
// luôn kèm biểu tượng và chữ. Mã chưa khai báo hiển thị nhóm trung tính với chính mã đó.

export type StatusTone = "success" | "warning" | "danger" | "info" | "muted";

interface StatusDefinition {
  readonly tone: StatusTone;
  readonly label: string;
}

/** Mã trạng thái theo design-system.md §6. Nhãn ngoài RECRUITING do T-037 đặt, chờ nhóm duyệt. */
export const STATUS_DEFINITIONS = {
  ELIGIBLE: { tone: "success", label: "Đủ điều kiện" },
  SUBMITTED: { tone: "success", label: "Đã nộp" },
  PUBLISHED: { tone: "success", label: "Đã công bố" },
  RESULTS_PUBLISHED: { tone: "success", label: "Đã công bố kết quả" },
  ACCEPTED: { tone: "success", label: "Đã chấp nhận" },
  ACTIVE: { tone: "success", label: "Đang kích hoạt" },
  APPROVED: { tone: "success", label: "Đã duyệt" },
  LOCKED: { tone: "success", label: "Đã khóa điểm" },
  PASS: { tone: "success", label: "Đạt" },
  RECRUITING: { tone: "warning", label: "Đang tìm thêm thành viên" },
  LINK_FIX_REQUIRED: { tone: "warning", label: "Cần sửa đường dẫn" },
  PENDING: { tone: "warning", label: "Đang chờ" },
  NEEDS_INFO: { tone: "warning", label: "Cần bổ sung" },
  AWAITING_ADVISOR: { tone: "warning", label: "Chờ giảng viên xác nhận" },
  AWAITING_UNIT: { tone: "warning", label: "Chờ đơn vị duyệt" },
  AWAITING_ACCEPTANCE: { tone: "warning", label: "Chờ nghiệm thu" },
  STAGED: { tone: "warning", label: "Chờ công bố" },
  RESULTS_STAGED: { tone: "warning", label: "Chờ công bố kết quả" },
  FAIL: { tone: "danger", label: "Không đạt" },
  REJECTED: { tone: "danger", label: "Bị từ chối" },
  SUSPENDED: { tone: "danger", label: "Bị đình chỉ" },
  AUTO_HIDDEN: { tone: "danger", label: "Tạm ẩn" },
  ELIMINATED: { tone: "danger", label: "Dừng ở vòng này" },
  DRAFT: { tone: "info", label: "Bản nháp" },
  OPEN: { tone: "info", label: "Đang mở" },
  UPCOMING: { tone: "info", label: "Sắp diễn ra" },
  JUDGING: { tone: "info", label: "Đang chấm" },
  UNDER_REVIEW: { tone: "info", label: "Đang xét duyệt" },
  BOOKED: { tone: "info", label: "Đã đặt" },
  DONE: { tone: "success", label: "Đã hoàn thành" },
  CANCELLED: { tone: "muted", label: "Đã hủy" },
  INACTIVE: { tone: "muted", label: "Đã tắt" },
  CLOSED: { tone: "muted", label: "Đã đóng" },
  EXPIRED: { tone: "muted", label: "Đã hết hạn" },
  ARCHIVED: { tone: "muted", label: "Đã lưu trữ" },
  WITHDRAWN: { tone: "muted", label: "Đã rút" },
} as const satisfies Record<string, StatusDefinition>;

export type KnownStatus = keyof typeof STATUS_DEFINITIONS;

export function describeStatus(status: string): StatusDefinition {
  return Object.hasOwn(STATUS_DEFINITIONS, status)
    ? STATUS_DEFINITIONS[status as KnownStatus]
    : { tone: "muted", label: status };
}
