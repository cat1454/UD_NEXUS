# packages/core

Quy tắc nghiệp vụ dùng chung cho Web, Realtime và Worker.

- Chỉ chứa hàm thuần. Không import Next.js, Prisma, Socket.IO, BullMQ, không đọc CSDL hay gọi mạng. Phụ thuộc bên ngoài duy nhất là `zod` (xem `docs/project/04-phuong-phap.md`).
- Hàm cần dữ liệu thì nhận dữ liệu qua tham số; phía app tự truy vấn rồi truyền vào.
- Xuất mọi API công khai qua `src/index.ts`. App không import đường dẫn sâu như `@ud-nexus/core/src/...`.
- Thư mục: `src/api/` (lỗi, danh mục lỗi, phân trang, validation, correlation id), `src/auth/` (consent, xác minh), `src/drop/` (Phiên ghép đội), `src/env.ts` (đọc biến môi trường).
- Logic Phiên ghép đội phải khớp `docs/design/06-phien-ghep-doi-test-cases.md`; thêm test theo mã test case trong tài liệu đó.
- Kiểm tra: `pnpm --filter @ud-nexus/core test`.
