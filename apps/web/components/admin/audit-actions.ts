// Tên tiếng Việt của mã hành động trong nhật ký hệ thống (SC-39). Mã gốc vẫn hiện kèm để đối chiếu;
// mã chưa có tên thì chỉ hiện mã, nên thêm hành động mới không làm hỏng trang.
const AUDIT_ACTION_NAMES: Readonly<Record<string, string>> = {
  IDENTITY_VIEWED: "Xem danh tính người đăng ẩn danh",
  MODERATION_REPORT_RESOLVED: "Xử lý báo cáo vi phạm",
  MODERATION_APPEAL_ACCEPTED: "Chấp nhận khiếu nại",
  MODERATION_APPEAL_REJECTED: "Từ chối khiếu nại",
  SYSTEM_ROLE_CHANGED: "Đổi vai trò hệ thống",
  STUDENT_VERIFIED: "Xác thực sinh viên",
  STUDENT_VERIFICATION_REJECTED: "Từ chối xác thực sinh viên",
  EMAIL_DOMAIN_CREATED: "Thêm tên miền email",
  ORGANIZER_UNIT_APPROVED: "Duyệt đơn vị tổ chức",
  ORGANIZER_UNIT_SUSPENDED: "Tạm ngưng đơn vị tổ chức",
  ORGANIZER_UNIT_REOPENED: "Mở lại đơn vị tổ chức",
  ORGANIZER_UNIT_GRANTED: "Cấp đơn vị tổ chức",
  ORGANIZER_UNIT_LEAD_INVITED: "Mời trưởng đơn vị tổ chức",
  ORGANIZER_UNIT_PARENT_ATTACHED: "Gắn đơn vị cấp trên",
  ORGANIZER_UNIT_LOGO_UPLOADED: "Tải logo đơn vị",
  ORGANIZER_UNIT_LOGO_REMOVED: "Gỡ logo đơn vị",
  ORGANIZER_MEMBER_ROLE_CHANGED: "Đổi vai trò thành viên đơn vị",
  ORGANIZER_MEMBER_REVOKED: "Gỡ thành viên đơn vị",
  COMPETITION_UPDATED: "Sửa cuộc thi",
  COMPETITION_PUBLISHED: "Công bố cuộc thi",
  COMPETITION_JUDGING_OPENED: "Mở chấm cuộc thi",
  COMPETITION_ARCHIVED: "Lưu trữ cuộc thi",
  COMPETITION_DELETED: "Xóa cuộc thi",
  COMPETITION_BANNER_UPLOADED: "Tải ảnh bìa cuộc thi",
  COMPETITION_BANNER_REMOVED: "Gỡ ảnh bìa cuộc thi",
  COMPETITION_RULES_FILE_UPLOADED: "Tải tệp thể lệ",
  COMPETITION_APPEARANCE_UPDATED: "Đổi giao diện cuộc thi",
  COMPETITION_APPEARANCE_ASSET_UPLOADED: "Tải hình giao diện cuộc thi",
  COMPETITION_APPEARANCE_ASSET_REMOVED: "Gỡ hình giao diện cuộc thi",
  COMPETITION_ORGANIZER_ASSIGNED: "Phân công người vào Ban tổ chức cuộc thi",
  COMPETITION_ORGANIZER_INVITED: "Mời vào Ban tổ chức cuộc thi",
  COMPETITION_ORGANIZER_JOINED: "Tham gia Ban tổ chức cuộc thi",
  COMPETITION_ORGANIZER_ROLE_CHANGED: "Đổi vai trò trong Ban tổ chức cuộc thi",
  COMPETITION_ORGANIZER_REVOKED: "Gỡ khỏi Ban tổ chức cuộc thi",
  ROUND_OPEN: "Mở vòng thi",
  ROUND_CLOSED: "Đóng vòng thi",
  ROUND_JUDGING: "Chuyển vòng sang chấm điểm",
  ROUND_DELETED: "Xóa vòng thi",
  ROUND_DEADLINE_EXTENDED: "Gia hạn vòng thi",
  ROUND_REMINDERS_SENT: "Gửi nhắc hạn nộp",
  ROUND_MENTORING_UPDATED: "Đổi thiết lập cố vấn của vòng",
  SUBMISSION_EXTENDED: "Gia hạn nộp cho đội",
  SUBMISSION_LINK_FIX_REQUIRED: "Yêu cầu đội sửa liên kết",
  SUBMISSION_LINK_FIXED: "Đội đã sửa liên kết",
  SUBMISSION_LINK_FIX_EXPIRED: "Hết hạn sửa liên kết",
  JUDGE_ASSIGNED: "Phân công giám khảo",
  JUDGE_ASSIGNMENT_REPLACED: "Thay giám khảo",
  JUDGE_ASSIGNMENT_COI_REPLACED: "Thay giám khảo do xung đột lợi ích",
  JUDGE_COI_DECLARED: "Khai báo xung đột lợi ích",
  JUDGE_FACULTY_REVIEWED: "Rà soát xung đột lợi ích theo khoa",
  JUDGE_REMOVED: "Gỡ giám khảo",
  JUDGE_SCORE_UNLOCKED: "Mở khóa bảng điểm",
  MENTOR_REMOVED: "Gỡ cố vấn",
  MENTOR_SLOT_CREATED: "Tạo khung giờ cố vấn",
  MENTOR_SLOT_UPDATED: "Sửa khung giờ cố vấn",
  MENTOR_SLOT_CANCELLED: "Hủy khung giờ cố vấn",
  MENTOR_SLOT_DELETED: "Xóa khung giờ cố vấn",
  MENTOR_BOOKING_CREATED: "Đặt lịch cố vấn",
  MENTOR_BOOKING_CANCELLED: "Hủy lịch cố vấn",
  MENTOR_FEEDBACK_CREATED: "Gửi góp ý cố vấn",
  COUNCIL_ASSIGN: "Chỉ định Trưởng Ban giám khảo",
  COUNCIL_DRAFT_SAVED: "Lưu dự thảo kết quả",
  COUNCIL_SUBMIT: "Gửi duyệt kết quả",
  COUNCIL_WITHDRAW: "Thu hồi dự thảo kết quả",
  COUNCIL_APPROVE: "Xác nhận kết quả",
  COUNCIL_RETURN: "Trả lại dự thảo kết quả",
  RESULT_TIE_DECIDED: "Quyết định thứ tự đội đồng điểm",
  RESULTS_PUBLISHED: "Công bố kết quả",
  RESULTS_PUBLISH_SCHEDULED: "Hẹn giờ công bố kết quả",
  RESULTS_PUBLISH_CANCELLED: "Hủy hẹn giờ công bố",
  RESULT_POST_CHOICE_SET: "Chọn đăng kết quả lên Bảng tin",
  RESULT_PHOTO_UPLOADED: "Tải ảnh kết quả",
  RESULT_PHOTO_REMOVED: "Gỡ ảnh kết quả",
  EXTRA_AWARD_GRANTED: "Trao giải bổ sung",
  EXTRA_AWARD_REMOVED: "Gỡ giải bổ sung",
};

export const AUDIT_ACTION_OPTIONS = Object.entries(AUDIT_ACTION_NAMES)
  .map(([code, name]) => ({ code, name }))
  .sort((a, b) => a.name.localeCompare(b.name, "vi"));

/** Tên tiếng Việt của mã hành động, hoặc null khi chưa có tên. */
export function auditActionName(code: string): string | null {
  return Object.hasOwn(AUDIT_ACTION_NAMES, code) ? AUDIT_ACTION_NAMES[code]! : null;
}

export interface AuditFilters {
  readonly actorId: string;
  readonly action: string;
  readonly from: string;
  readonly to: string;
}

/** Ô ngày giờ hiểu theo giờ Việt Nam, không theo múi giờ của máy đang mở trang. */
export function vnDateTimeToIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}:00+07:00`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** "2026-12-19T08:30" thành "08:30, 19/12/2026". */
function formatInput(value: string): string {
  const [date = "", time = ""] = value.split("T");
  return `${time}, ${date.split("-").reverse().join("/")}`;
}

/** Khoảng thời gian đang áp dụng, dùng cho bộ lọc và cho phạm vi kiểm tra. */
export function describeAuditRange({ from, to }: Pick<AuditFilters, "from" | "to">): string {
  if (from && to) return `từ ${formatInput(from)} đến ${formatInput(to)}`;
  if (from) return `từ ${formatInput(from)} đến nay`;
  if (to) return `đến ${formatInput(to)}`;
  return "toàn bộ thời gian";
}

/** Các điều kiện lọc đang áp dụng; rỗng khi chưa lọc. */
export function describeAuditFilters(filters: AuditFilters): readonly string[] {
  return [
    filters.action ? `hành động ${auditActionName(filters.action) ?? filters.action}` : null,
    filters.actorId ? `người thực hiện ${filters.actorId}` : null,
    filters.from || filters.to ? describeAuditRange(filters) : null,
  ].filter((part): part is string => part !== null);
}
