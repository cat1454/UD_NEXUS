# apps/realtime

Máy chủ Socket.IO cho Phiên ghép đội ẩn danh, kênh kết nối và thông báo. Cổng mặc định 4001, health check ở `GET /health/live`.

- Chỉ xử lý kết nối thời gian thực. Không viết route HTTP nghiệp vụ (thuộc `apps/web`) hay job nền (thuộc `apps/worker`).
- Quy tắc nghiệp vụ, ví dụ ghép đội trong `packages/core/src/drop/`, gọi từ `@ud-nexus/core`; không chép lại logic vào đây.
- Đọc cấu hình qua các hàm trong `@ud-nexus/core` (`readPort`, `readOrigin`) để báo lỗi cấu hình thống nhất.
- Gói `@ud-nexus/*` khai báo trong `devDependencies` vì tsdown gói chúng vào `dist`; thư viện bên ngoài dùng lúc chạy thì khai báo trong `dependencies`.
- Kiểm tra: `pnpm --filter @ud-nexus/realtime typecheck` và `lint`. Gói này chưa có test.
