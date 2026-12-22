// Cơ chế khóa đội thi dùng chung trong transaction cho các thao tác ghi đồng thời trên cùng đội
// (API-23 tạo lại mã mời ở T-021; API-24/API-25 gia nhập đội ở T-022; rời/loại/rút đội ở các task sau).
import type { Prisma } from "@ud-nexus/db";

/**
 * Khóa tuần tự theo `teamId` ở mức giao dịch PostgreSQL bằng `pg_advisory_xact_lock`.
 *
 * Lý do dùng transaction-scoped advisory lock thay vì `UPDATE` giả hay raw `SELECT ... FOR UPDATE`:
 * - Không chạm hàng `teams` nên không có side effect làm đổi `updated_at` và không sinh dead tuple
 *   kể cả khi giao dịch đọc-kiểm tra rồi ném lỗi (`403`/`409`) hoặc commit mà không sửa bản ghi `teams`.
 * - Tự động giải phóng khi giao dịch `COMMIT` hoặc `ROLLBACK`, không bao giờ rò rỉ khóa.
 * - `pg_catalog.pg_advisory_xact_lock` và `hashtextextended` độc lập hoàn toàn với `search_path`,
 *   chạy nhất quán cả trên `public` lẫn schema tạm cô lập của `@prisma/adapter-pg`.
 *
 * Mọi thao tác làm đổi sĩ số hoặc xoay vòng mã mời của đội (T-021, T-022 và các task sau)
 * phải gọi hàm này ở đầu `$transaction` trước khi đọc dữ liệu đội.
 */
export function teamAdvisoryLockKey(teamId: string): string {
  // Chuẩn hóa UUID về chữ thường trước khi băm để hai cách viết hoa/thường của cùng một teamId
  // (PostgreSQL coi là cùng UUID, nhưng Zod giữ nguyên hoa/thường) luôn chờ trên cùng một khóa.
  return `ud_nexus:team:${teamId.trim().toLowerCase()}`;
}

export function userAdvisoryLockKey(userId: string): string {
  return `ud_nexus:user:${userId.trim().toLowerCase()}`;
}

export async function lockTeamForUpdate(
  tx: Prisma.TransactionClient,
  teamId: string,
): Promise<void> {
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${teamAdvisoryLockKey(teamId)}, 0))
  `;
}

/**
 * Khóa tuần tự theo `userId` ở mức giao dịch PostgreSQL bằng `pg_advisory_xact_lock`
 * để đồng bộ cập nhật định danh và trạng thái tài khoản (`API-08`, `API-134`, `completeOidcLogin`,
 * `lockAccount`) với lúc đọc/chụp `university_id` vào `TeamMember` trong `joinLockedTeam` (`API-24`, `API-25`).
 *
 * Thứ tự khóa bắt buộc khi giữ cả hai khóa là `team -> user` để không xảy ra deadlock.
 */
export async function lockUserIdentityForUpdate(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${userAdvisoryLockKey(userId)}, 0))
  `;
}
