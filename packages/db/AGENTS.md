# packages/db

Prisma schema, migration, seed và client dùng chung cho Web, Realtime, Worker.

- Đổi schema: sửa `prisma/schema.prisma`, đối chiếu `docs/design/data/db.json`, rồi tạo migration bằng `pnpm --filter @ud-nexus/db db:migrate`. Không sửa migration đã merge; cần đổi thì tạo migration mới.
- Không sửa tay `src/generated/` (sinh bằng `db:generate`, không commit).
- Seed phải chạy lại nhiều lần không sinh bản ghi trùng (upsert). Tài khoản mẫu chỉ tạo khi `SEED_DEMO_ACCOUNTS=true`.
- Dữ liệu seed nằm trong package, cạnh mã đọc nó (ví dụ `src/seed/email-domains-seed.json`). Không import tệp ngoài `packages/db`, vì image Docker không chứa `docs/`.
- Không viết logic nghiệp vụ ở đây; chỉ có client, kiểu dữ liệu, seed và truy vấn đọc dùng chung.
- Truy vấn đọc dùng chung: khi nhiều app cần cùng một truy vấn mà lệch điều kiện sẽ thành lỗi bảo mật (ví dụ `findAccessGrants` trong `src/access-grants.ts` cho phân quyền của Web và Realtime). Hàm chỉ trả dữ liệu; quyết định cho phép hay từ chối đặt ở `packages/core`. Xuất qua `src/index.ts`.
- Kiểm tra: `pnpm --filter @ud-nexus/db test`. Migration, ràng buộc và seed cần Postgres: `test:integration` (CI còn kiểm tra schema khớp migration bằng `prisma migrate diff`).
