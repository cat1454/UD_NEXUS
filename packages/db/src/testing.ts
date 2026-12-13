// Tiện ích cho test tích hợp của các gói khác (Web, Worker): tạo schema PostgreSQL tạm, áp migration,
// trả Prisma Client trỏ vào schema đó và hàm xóa schema. Chỉ import từ test.
// Ủy quyền vòng đời schema tạm cho `./testing/database` để duy trì một implementation duy nhất
// (gồm guard NODE_ENV=production, escape identifier và dọn schema khi migrate lỗi).
import { createIsolatedTestDatabase, type IsolatedTestDatabase } from "./testing/database";

export type TestDatabase = Pick<IsolatedTestDatabase, "prisma" | "schemaName" | "drop">;

/**
 * Tạo schema tạm `<prefix>_<ngẫu nhiên>` trên DATABASE_URL và áp toàn bộ migration.
 * `prefix` chỉ gồm chữ thường, số và `_` (không dùng `public` hoặc `pg_*`).
 */
export function createTestDatabase(prefix: string): Promise<TestDatabase> {
  return createIsolatedTestDatabase(prefix);
}
