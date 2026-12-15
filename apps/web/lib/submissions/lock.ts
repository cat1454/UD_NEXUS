// Cơ chế khóa bài nộp dùng chung trong `$transaction` (T-055, D14, Tab 3 `submissions`).
// Dùng transaction-scoped advisory lock giống `teams/lock.ts` để độc lập với `search_path`
// (hoạt động nhất quán trên cả `public` lẫn schema tạm cô lập của `@prisma/adapter-pg`)
// và không gây side effect lên `updated_at`.
import type { Prisma } from "@ud-nexus/db";

/**
 * Khóa tuần tự theo `submissionId` ở mức giao dịch PostgreSQL bằng `pg_advisory_xact_lock`.
 * Mọi thao tác tạo phiên bản hoặc cập nhật con trỏ/manifest (`API-29`, `API-33`, và `T-058`/`T-088`/`API-38`)
 * phải gọi hàm này ở đầu `$transaction` trước khi đọc dữ liệu bài nộp.
 */
export async function lockSubmissionForUpdate(
  tx: Prisma.TransactionClient,
  submissionId: string,
): Promise<void> {
  const normalizedId = submissionId.trim().toLowerCase();
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${`ud_nexus:submission:${normalizedId}`}, 0))
  `;
}
