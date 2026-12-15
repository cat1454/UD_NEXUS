# packages/core

Quy tắc nghiệp vụ dùng chung cho Web, Realtime và Worker.

- Chỉ chứa hàm thuần. Không import Next.js, Prisma, Socket.IO, BullMQ, không đọc CSDL hay gọi mạng. Phụ thuộc bên ngoài duy nhất là `zod` (xem `docs/project/04-phuong-phap.md`).
- Hàm cần dữ liệu thì nhận dữ liệu qua tham số; phía app tự truy vấn rồi truyền vào.
- Xuất mọi API công khai qua `src/index.ts`. App không import đường dẫn sâu như `@ud-nexus/core/src/...`.
- Thư mục: `src/api/` (lỗi, danh mục lỗi, phân trang, validation, correlation id), `src/auth/` (consent, xác minh), `src/drop/` (Phiên ghép đội), `src/notifications/` (kênh, nhóm sự kiện, hợp đồng sự kiện NOTIFY), `src/env.ts` (đọc biến môi trường).
- Phát thông báo (U12, T-044): trong giao dịch nghiệp vụ gọi `enqueueEvent(tx, buildNotifyEvent({ aggregateType, aggregateId, dedupeKey, type, eventGroup, recipientIds, title, body?, linkPath? }))`. `dedupeKey` ổn định theo sự kiện nghiệp vụ để chạy lại không phát đôi; một sự kiện tối đa 1000 người nhận, nhiều hơn thì chia nhiều sự kiện; `body` gửi nguyên văn qua email nên không đưa OTP, token hay dữ liệu nhạy cảm vào. Worker lo lưu thông báo, chọn kênh theo tùy chọn người dùng và gửi email, không phải sửa gì.
- Logic Phiên ghép đội phải khớp `docs/design/06-phien-ghep-doi-test-cases.md`; thêm test theo mã test case trong tài liệu đó.
- Kiểm tra: `pnpm --filter @ud-nexus/core test`.
