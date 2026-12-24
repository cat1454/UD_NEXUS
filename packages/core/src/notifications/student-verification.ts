// Thông báo kết quả xét hồ sơ sinh viên (QT1; API-106, API-120; ADR-51, ADR-52).
import { buildNotifyEvent, type NotifyOutboxEvent } from "./event";

export interface StudentVerificationDecidedInput {
  readonly userId: string;
  /** `audit_logs.id` của quyết định: mỗi quyết định báo đúng một lần. */
  readonly auditId: bigint;
  readonly decision: "VERIFY" | "REJECT";
  readonly reason: string | null;
  /** Tên cuộc thi khi Ban tổ chức xét; `null` khi Quản trị viên xét. */
  readonly competitionTitle: string | null;
}

/**
 * Lý do từ chối gửi kèm vì sinh viên không xem được ở đâu khác; ghi chú khi xác minh là nội bộ nên chỉ
 * nằm trong nhật ký. Chỉ Quản trị viên từ chối mới chặn tạo và vào đội (ADR-48).
 */
export function buildStudentVerificationDecidedEvent(
  input: StudentVerificationDecidedInput,
): NotifyOutboxEvent {
  return buildNotifyEvent({
    aggregateType: "USER",
    aggregateId: input.userId,
    dedupeKey: `student-verification:${input.auditId}`,
    eventGroup: "ROLE_EVENTS",
    recipientIds: [input.userId],
    linkPath: "/teams",
    ...(input.decision === "VERIFY" ? verifiedContent(input) : rejectedContent(input)),
  });
}

function verifiedContent({ competitionTitle }: StudentVerificationDecidedInput) {
  const reviewer =
    competitionTitle === null ? "Quản trị viên" : `Ban tổ chức cuộc thi “${competitionTitle}”`;
  return {
    type: "STUDENT_VERIFIED",
    title: "Hồ sơ sinh viên của bạn đã được xác minh",
    body: `${reviewer} đã xác minh trường và MSSV của bạn.`,
  };
}

function rejectedContent({ competitionTitle, reason }: StudentVerificationDecidedInput) {
  const guidance =
    competitionTitle === null
      ? "Bạn chưa thể tạo hoặc vào đội mới. Xác minh bằng email trường để dùng ngay, hoặc sửa trường và MSSV rồi chờ Quản trị viên xét lại."
      : `Ban tổ chức cuộc thi “${competitionTitle}” chưa xác minh được trường và MSSV của bạn. Xác minh bằng email trường, hoặc sửa trường và MSSV rồi nhờ Ban tổ chức xét lại.`;
  return {
    type: "STUDENT_VERIFICATION_REJECTED",
    title: "Hồ sơ sinh viên của bạn bị từ chối xác minh",
    body: reason === null ? guidance : `${guidance} Lý do: ${reason}`,
  };
}
