// Hằng số và kiểu trạng thái dùng chung cho liên kết bài nộp (T-055, T-057, T-058, T-088).
// Không import runtime Node/Prisma/Next.js để @ud-nexus/core chạy thuần trên cả client và server.

export const SUBMISSION_LINK_CHECK_STATUSES = [
  "PENDING",
  "PUBLIC_OK",
  "PRIVATE",
  "BLOCKED_DOMAIN",
  "UNREACHABLE",
] as const;
export type SubmissionLinkCheckStatus = (typeof SUBMISSION_LINK_CHECK_STATUSES)[number];

export const SUBMISSION_LINK_URL_MAX_LENGTH = 2048;
