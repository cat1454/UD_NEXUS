// Quy tắc hiển thị của trang Quyền dữ liệu (SC-07, U04, T-187).
import { CONSENT_POLICY_VERSION, CONSENT_PURPOSES, type ConsentPurpose } from "@ud-nexus/core/auth";
import type { z } from "zod";

import type { myConsentsSchema } from "@/lib/consents/endpoints";

export type MyConsent = z.output<typeof myConsentsSchema>[number];

export type ConsentStatus =
  | { readonly kind: "ACTIVE"; readonly at: string }
  | { readonly kind: "WITHDRAWN"; readonly at: string }
  | { readonly kind: "NONE" };

/** Trạng thái từng mục đích ở điều khoản hiện hành; bản đồng ý theo điều khoản cũ không còn tính (QT12). */
export function consentStatuses(
  records: readonly MyConsent[],
): Readonly<Record<ConsentPurpose, ConsentStatus>> {
  const statusOf = (purpose: ConsentPurpose): ConsentStatus => {
    const record = records.find(
      (row) => row.purpose === purpose && row.termsVersion === CONSENT_POLICY_VERSION,
    );
    if (record === undefined) return { kind: "NONE" };
    return record.withdrawnAt === null
      ? { kind: "ACTIVE", at: record.grantedAt }
      : { kind: "WITHDRAWN", at: record.withdrawnAt };
  };
  return Object.fromEntries(
    CONSENT_PURPOSES.map((purpose) => [purpose, statusOf(purpose)]),
  ) as Record<ConsentPurpose, ConsentStatus>;
}

/** Điều thay đổi ngay khi thu hồi; mục bắt buộc không có vì không thu hồi riêng được. */
export const WITHDRAW_EFFECTS: Readonly<Partial<Record<ConsentPurpose, string>>> = {
  STUDENT_CODE:
    "Bạn sẽ không khai báo hoặc sửa MSSV được nữa. MSSV đã lưu vẫn nằm trong hồ sơ cho tới khi bạn yêu cầu xóa tài khoản.",
  CHAT_HISTORY:
    "Bạn sẽ không đăng ký Phiên ghép đội hay gửi tin nhắn được nữa. Tin đã gửi vẫn được lưu tối đa 90 ngày.",
};

export interface DataRequest {
  readonly requestId: string;
  readonly status: "PENDING" | "PROCESSING" | "DONE" | "REJECTED";
  readonly createdAt: string;
  readonly processedAt: string | null;
  readonly exportExpiresAt: string | null;
  readonly downloadUrl: string | null;
  readonly rejectReason: string | null;
}

export function isOpenRequest(request: DataRequest | null): boolean {
  return request?.status === "PENDING" || request?.status === "PROCESSING";
}
