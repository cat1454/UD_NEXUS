// Chấp thuận xử lý dữ liệu cá nhân theo mục đích và phiên bản điều khoản (QT12, G05, API-03).

export const CONSENT_PURPOSES = ["CORE_PROCESSING", "STUDENT_CODE", "CHAT_HISTORY"] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

/**
 * Phiên bản điều khoản hiện hành. Đổi nội dung điều khoản thì tăng giá trị này: mọi người dùng sẽ được
 * chuyển tới màn hình chấp thuận ở lần đăng nhập kế tiếp. Tối đa 20 ký tự (consent_records.policy_version).
 */
export const CONSENT_POLICY_VERSION = "2026.12";

/** Mục đích bắt buộc để dùng hệ thống; thiếu thì đăng nhập xong phải qua màn hình chấp thuận. */
export const REQUIRED_CONSENT_PURPOSE: ConsentPurpose = "CORE_PROCESSING";

/** Điều kiện của một bản chấp thuận đang hiệu lực, dùng làm `where` khi đọc consent_records. */
export interface ActiveConsentFilter {
  readonly purpose: ConsentPurpose;
  readonly policyVersion: string;
  readonly withdrawnAt: null;
}

/**
 * Bản chấp thuận `purpose` còn hiệu lực (QT12): đúng phiên bản điều khoản hiện hành và chưa rút. Chấp
 * thuận bản cũ không được kế thừa. Web, Realtime và Worker cùng lọc bằng điều kiện này để không ai cho
 * qua người mà nơi khác đã chặn.
 */
export function activeConsentFilter(purpose: ConsentPurpose): ActiveConsentFilter {
  return { purpose, policyVersion: CONSENT_POLICY_VERSION, withdrawnAt: null };
}

/** Mục đích lưu lịch sử thảo luận Phiên ghép đội (QT12): cần để đăng ký, gửi tin và được ghép phòng. */
export const CHAT_HISTORY_CONSENT_PURPOSE: ConsentPurpose = "CHAT_HISTORY";

/**
 * Chấp thuận CHAT_HISTORY còn hiệu lực. Web (API-46/API-47), Realtime (WS-04) và Worker ghép phòng
 * (T-068) gọi hàm này thay vì tự truyền mục đích, để cả ba luôn lọc cùng một điều kiện.
 */
export function activeChatHistoryConsentFilter(): ActiveConsentFilter {
  return activeConsentFilter(CHAT_HISTORY_CONSENT_PURPOSE);
}

export interface ConsentState {
  readonly purpose: string;
  readonly policyVersion: string;
  readonly withdrawnAt: Date | null;
}

/** Người dùng còn phải chấp thuận khi chưa có CORE_PROCESSING đang hiệu lực ở phiên bản `version`. */
export function isConsentRequired(
  records: readonly ConsentState[],
  version: string = CONSENT_POLICY_VERSION,
): boolean {
  return !records.some(
    (record) =>
      record.purpose === REQUIRED_CONSENT_PURPOSE &&
      record.policyVersion === version &&
      record.withdrawnAt === null,
  );
}

export interface ExistingConsent {
  readonly id: string;
  readonly purpose: string;
  readonly withdrawnAt: Date | null;
}

export interface ConsentGrantPlan {
  /** Mục đích chưa có bản ghi ở phiên bản này: tạo mới. */
  readonly create: readonly ConsentPurpose[];
  /** Bản ghi đã rút lại: cấp lại (xóa withdrawn_at, đặt granted_at mới). */
  readonly regrantIds: readonly string[];
}

/**
 * Tính thay đổi cần ghi khi người dùng đồng ý các mục đích `purposes` ở một phiên bản điều khoản.
 * `existing` là các bản ghi cùng phiên bản của người dùng. Mục đích đang hiệu lực giữ nguyên để
 * granted_at phản ánh lần đồng ý đầu tiên.
 */
export function planConsentGrants(
  existing: readonly ExistingConsent[],
  purposes: readonly ConsentPurpose[],
): ConsentGrantPlan {
  const unique = [...new Set(purposes)];
  const byPurpose = new Map(existing.map((record) => [record.purpose, record]));
  return {
    create: unique.filter((purpose) => !byPurpose.has(purpose)),
    regrantIds: unique.flatMap((purpose) => {
      const record = byPurpose.get(purpose);
      return record !== undefined && record.withdrawnAt !== null ? [record.id] : [];
    }),
  };
}
