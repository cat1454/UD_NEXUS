// Yêu cầu trích xuất hoặc xóa dữ liệu cá nhân (U04, QT12, T-045): hằng số và mốc hạn dùng chung Web, Worker.
export { ACCOUNT_DELETION_BLOCKERS, type AccountDeletionBlocker } from "./deletion";

const MS_PER_HOUR = 3_600_000;

export const DATA_REQUEST_KINDS = ["EXPORT", "DELETE"] as const;
export type DataRequestKind = (typeof DATA_REQUEST_KINDS)[number];
export const DATA_REQUEST_STATUSES = ["PENDING", "PROCESSING", "DONE", "REJECTED"] as const;
export type DataRequestStatus = (typeof DATA_REQUEST_STATUSES)[number];

/** Loại sự kiện Outbox; `aggregateId` là id yêu cầu, payload rỗng. */
export const DATA_EXPORT_REQUESTED = "DATA_EXPORT_REQUESTED";
export const DATA_DELETE_REQUESTED = "DATA_DELETE_REQUESTED";

/** Tệp xuất lưu tối đa 7 ngày; mỗi đường dẫn tải sống tối đa 24 giờ và không quá hạn lưu tệp. */
export const DATA_EXPORT_RETENTION_DAYS = 7;
export const DATA_EXPORT_LINK_HOURS = 24;

/** Cụm từ phải gõ lại khi yêu cầu xóa tài khoản (SC-07). */
export const ACCOUNT_DELETION_CONFIRM_TEXT = "XÓA TÀI KHOẢN";

export function dataExportExpiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + DATA_EXPORT_RETENTION_DAYS * 24 * MS_PER_HOUR);
}

export function dataExportLinkExpiresAt(now: Date, exportExpiresAt: Date): Date {
  return new Date(
    Math.min(now.getTime() + DATA_EXPORT_LINK_HOURS * MS_PER_HOUR, exportExpiresAt.getTime()),
  );
}

/** Chuẩn hóa Unicode vì bộ gõ tiếng Việt có thể gửi dấu tổ hợp; vẫn phân biệt chữ hoa, chữ thường. */
export function isDeletionConfirmed(text: string | undefined): boolean {
  return text?.normalize("NFC").trim() === ACCOUNT_DELETION_CONFIRM_TEXT;
}
