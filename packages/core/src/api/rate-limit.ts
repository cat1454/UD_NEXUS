// Ngưỡng giới hạn tần suất dùng chung (Tab 2 "Giới hạn tần suất", T-049). Mỗi quy tắc đếm theo cửa sổ
// trượt trên Redis; vượt ngưỡng trả 429 RATE_LIMITED kèm retryAfterSeconds và header Retry-After.
// Ngưỡng riêng của OTP email trường nằm ở `auth/school-email.ts` vì gắn với trạng thái mã OTP.

export interface RateLimitRule {
  /** Tên ngắn, nằm trong khóa Redis; đổi tên là bộ đếm cũ bị bỏ. */
  readonly name: string;
  readonly limit: number;
  readonly windowSeconds: number;
}

const ONE_MINUTE_SECONDS = 60;

export const RATE_LIMIT_RULES = {
  /** Đăng nhập: 10 lần/phút/IP (API-01). */
  login: { name: "login", limit: 10, windowSeconds: ONE_MINUTE_SECONDS },
  /** Tin nhắn trong phòng thảo luận: 1 tin/giây/tài khoản (WS-04). */
  dropMessage: { name: "drop_message", limit: 1, windowSeconds: 1 },
  /** Tin nhắn kênh Bảng tin: 1 tin/giây/tài khoản, một bộ đếm cho cả API-65 và WS-14 (T-104). */
  feedChannelMessage: { name: "feed_channel_message", limit: 1, windowSeconds: 1 },
  /** Tự lưu bản nháp bài nộp: 30 lần/phút/tài khoản (API-29, M-3 của T-112). Mỗi lần lưu tạo một phiên bản (QT7). */
  submissionDraft: { name: "submission_draft", limit: 30, windowSeconds: ONE_MINUTE_SECONDS },
  /** Khôi phục phiên bản bài nộp: 10 lần/phút/tài khoản (API-33, M-3 của T-112). */
  submissionRestore: { name: "submission_restore", limit: 10, windowSeconds: ONE_MINUTE_SECONDS },
  /**
   * Kiểm tra trước, nộp bài và sửa liên kết: tổng 10 lần/phút/tài khoản (API-34, API-35, API-36). Kiểm tra
   * trước và nộp bài gọi ra ngoài tới 20 liên kết mỗi lần nên dùng chung một bộ đếm.
   */
  submissionCheck: { name: "submission_check", limit: 10, windowSeconds: ONE_MINUTE_SECONDS },
  /** Mời thành viên đơn vị: 10 lần/phút/tài khoản (API-79, API-205, API-206), mỗi lần gửi một email. */
  unitInvitation: { name: "unit_invitation", limit: 10, windowSeconds: ONE_MINUTE_SECONDS },
  /** Gửi hồ sơ, minh chứng và logo đơn vị: đăng ký mở cho mọi tài khoản nên chặn tải tệp dồn dập. */
  unitProfile: { name: "unit_profile", limit: 10, windowSeconds: ONE_MINUTE_SECONDS },
  /** Ảnh đội đạt giải: đủ để tải lần lượt cho cả danh sách giải trong một phút (API-227). */
  resultPhoto: { name: "result_photo", limit: 30, windowSeconds: ONE_MINUTE_SECONDS },
  /** Mức trần chung cho mọi request ghi đã đăng nhập: 300 lần/phút/tài khoản, cộng dồn với ngưỡng riêng. */
  accountWrite: { name: "account_write", limit: 300, windowSeconds: ONE_MINUTE_SECONDS },
  /** Tin nhắn kênh kết nối 7 ngày: 1 tin/giây/tài khoản, chung cho API-54 và WS-14 (T-100). */
  savedChannelMessage: { name: "saved_channel_message", limit: 1, windowSeconds: 1 },
  /** Báo cáo nội dung: 20 lần/giờ/tài khoản (Tab 2). */
  report: { name: "report", limit: 20, windowSeconds: 60 * 60 },
  /** API công khai cho trang chủ khách (API-177, API-178): 60 lần/phút/IP (#359). */
  publicLanding: { name: "public_landing", limit: 60, windowSeconds: ONE_MINUTE_SECONDS },
} as const satisfies Record<string, RateLimitRule>;

const RATE_LIMIT_KEY_PREFIX = "rate_limit";

/** Khóa Redis của một bộ đếm, vd. `rate_limit:login:ip:203.0.113.7`. */
export function rateLimitKey(rule: RateLimitRule, subject: string): string {
  return `${RATE_LIMIT_KEY_PREFIX}:${rule.name}:${subject}`;
}
