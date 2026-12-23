// Quy tắc hiển thị đơn vào đội (U06, T-426).
import { isClientApiError } from "./api-client";
import type { MyApplication } from "./application-client";

export interface ApplicationProblem {
  readonly message: string;
  readonly hint?: string;
  readonly errorCode?: string;
}

/** Ưu tiên lỗi của từng ô nhập, rồi tới thông báo kèm hướng dẫn của API. */
export function applicationProblem(error: unknown, fallback: string): ApplicationProblem {
  if (!isClientApiError(error)) {
    return { message: fallback, hint: "Kiểm tra mạng rồi thử lại." };
  }
  const details = error.details as { fields?: readonly { message: string }[] } | undefined;
  const field = details?.fields?.[0]?.message;
  return field === undefined
    ? { message: error.message, hint: error.hint, errorCode: error.errorCode }
    : { message: field };
}

type ApplicationStatus = MyApplication["status"];

export const MY_APPLICATION_LABELS: Readonly<Record<ApplicationStatus, string>> = {
  PENDING: "Chờ trả lời",
  ACCEPTED: "Đã được nhận",
  REJECTED: "Chưa được nhận",
  WITHDRAWN: "Đã rút",
  CANCELLED: "Đã hủy",
};

/** Câu giải thích bước tiếp theo; trạng thái tự nói đủ thì trả `null`. */
export function applicationNextStep(status: ApplicationStatus): string | null {
  switch (status) {
    case "REJECTED":
      return "Bạn có thể gửi đơn cho đội khác trong cuộc thi này.";
    case "CANCELLED":
      return "Đơn tự hủy vì bạn đã vào một đội khác, hoặc đội này đã rút khỏi cuộc thi.";
    default:
      return null;
  }
}

export type BlockingApplication = Pick<MyApplication, "recruitmentId" | "teamId" | "status">;

/** Cùng điều kiện với API-188: đang chờ thì chặn theo đội, bị từ chối thì chặn theo tin. */
export function blockingStatus(
  applications: readonly BlockingApplication[],
  target: { readonly recruitmentId: string; readonly teamId: string },
): "PENDING" | "REJECTED" | null {
  if (applications.some((row) => row.status === "PENDING" && row.teamId === target.teamId)) {
    return "PENDING";
  }
  const isRejected = applications.some(
    (row) => row.status === "REJECTED" && row.recruitmentId === target.recruitmentId,
  );
  return isRejected ? "REJECTED" : null;
}
