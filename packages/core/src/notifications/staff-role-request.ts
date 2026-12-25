// Thông báo kết quả duyệt yêu cầu làm Cán bộ, giảng viên (API-217; ADR-57).
import { buildNotifyEvent, type NotifyOutboxEvent } from "./event";

export interface StaffRoleRequestDecidedInput {
  readonly userId: string;
  /** Mỗi yêu cầu chỉ được xử lý một lần nên mã yêu cầu đủ để chống báo trùng. */
  readonly requestId: string;
  readonly decision: "APPROVE" | "REJECT";
  readonly reason: string;
}

/** Lý do chỉ gửi kèm khi từ chối; ghi chú khi duyệt là nội bộ nên chỉ nằm trong nhật ký. */
export function buildStaffRoleRequestDecidedEvent(
  input: StaffRoleRequestDecidedInput,
): NotifyOutboxEvent {
  const content =
    input.decision === "APPROVE"
      ? {
          type: "STAFF_ROLE_APPROVED",
          title: "Bạn đã được duyệt làm giảng viên",
          body: "Mở khu Giảng viên để đăng đề tài gợi ý và xác nhận đề tài sinh viên gửi.",
          linkPath: "/lecturer",
        }
      : {
          type: "STAFF_ROLE_REJECTED",
          title: "Yêu cầu làm giảng viên bị từ chối",
          body: `Bạn có thể gửi lại yêu cầu. Lý do: ${input.reason}`,
          linkPath: "/lecturer/link",
        };
  return buildNotifyEvent({
    aggregateType: "USER",
    aggregateId: input.userId,
    dedupeKey: `staff-role-request:${input.requestId}`,
    eventGroup: "ROLE_EVENTS",
    recipientIds: [input.userId],
    ...content,
  });
}
