# apps/realtime

Máy chủ Socket.IO cho Phiên ghép đội ẩn danh, kênh kết nối và thông báo. Cổng mặc định 4001, health check ở `GET /health/live` và `GET /health/ready` (CSDL, Redis).

- Namespace `/editor` (T-056): khóa trường hồ sơ dự thi (WS-18 → WS-21), nhận tin Web qua kênh Pub/Sub `submission:editor-events`, mã ở `src/editor/`.
- Chỉ xử lý kết nối thời gian thực. Không viết route HTTP nghiệp vụ (thuộc `apps/web`) hay job nền (thuộc `apps/worker`).
- Quy tắc nghiệp vụ, ví dụ ghép đội trong `packages/core/src/drop/`, gọi từ `@ud-nexus/core`; không chép lại logic vào đây.
- Đọc cấu hình qua các hàm trong `@ud-nexus/core` (`readPort`, `readOrigin`, `readRedisUrl`) để báo lỗi cấu hình thống nhất.
- Mọi kết nối phải qua xác thực phiên khi bắt tay (`src/session-auth.ts`, tra phiên trong CSDL); phòng chia sẻ giữa nhiều tiến trình qua Redis adapter.
- `REALTIME_PROCESSES` lớn hơn 1 thì `src/supervisor.ts` chạy nhiều tiến trình cùng nghe một cổng. Trạng thái trong bộ nhớ chỉ thuộc một tiến trình, nên thứ cần dùng chung phải để ở Redis hoặc CSDL. Chỉ nhận WebSocket, không bật lại long-polling vì cần sticky session.
- Tra phiên lúc bắt tay được gộp lô (`src/session-batch.ts`) nhưng không lưu đệm: phiên bị thu hồi phải bị từ chối ngay ở lần kết nối kế tiếp.
- Mỗi kết nối gửi tối đa 20 sự kiện/10 giây (`src/event-limit.ts`), mỗi tài khoản mở tối đa 10 kết nối một namespace, `/connections` là 40 (`src/connection-limit.ts`), đếm trong bộ nhớ của từng tiến trình. Thêm sự kiện gửi dày hoặc thêm kết nối ở Web thì rà lại hai mức này.
- Health check `/health/ready` dùng `checkReadiness` và `withSingleFlight` trong `@ud-nexus/core`; tạo phép kiểm một lần khi khởi động để CSDL treo không làm dồn truy vấn.
- Gói `@ud-nexus/*` khai báo trong `devDependencies` vì tsdown gói chúng vào `dist`; thư viện bên ngoài dùng lúc chạy thì khai báo trong `dependencies`.
- Kiểm tra: `pnpm --filter @ud-nexus/realtime test`, `typecheck` và `lint`. Test tích hợp `test:integration` cần PostgreSQL đã áp migration (`DATABASE_URL`) và Redis (`REDIS_URL`).
