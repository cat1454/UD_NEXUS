# packages/core

Quy tắc nghiệp vụ dùng chung cho Web, Realtime và Worker.

- Chỉ chứa hàm thuần. Không import Next.js, Prisma, Socket.IO, BullMQ, không đọc CSDL hay gọi mạng. Phụ thuộc bên ngoài duy nhất là `zod` (xem `docs/project/04-phuong-phap.md`).
- Hàm cần dữ liệu thì nhận dữ liệu qua tham số; phía app tự truy vấn rồi truyền vào.
- Xuất API công khai ở `src/<nhóm>/index.ts`; `src/index.ts` chỉ gộp các nhóm. Mã mới import theo nhóm, ví dụ `@ud-nexus/core/team`; `@ud-nexus/core` vẫn dùng được. App không import đường dẫn sâu như `@ud-nexus/core/src/...`.
- Nhóm mới cần `src/<nhóm>/index.ts`, một dòng trong `src/index.ts` và một đường dẫn con trong `exports` của `package.json`; `src/index.test.ts` kiểm tra cả ba.
- Thư mục: `src/api/` (lỗi, danh mục lỗi, phân trang, validation, correlation id), `src/auth/` (consent, xác minh), `src/drop/` (Phiên ghép đội), `src/notifications/` (kênh, nhóm sự kiện, hợp đồng sự kiện NOTIFY), `src/env.ts` (đọc biến môi trường).
- Phát thông báo (U12, T-044): trong giao dịch nghiệp vụ gọi `enqueueEvent(tx, buildNotifyEvent({ aggregateType, aggregateId, dedupeKey, type, eventGroup, recipientIds, title, body?, linkPath? }))`. `dedupeKey` ổn định theo sự kiện nghiệp vụ để chạy lại không phát đôi; một sự kiện tối đa 1000 người nhận, nhiều hơn thì chia nhiều sự kiện; `body` gửi nguyên văn qua email nên không đưa OTP, token hay dữ liệu nhạy cảm vào. Worker lo lưu thông báo, chọn kênh theo vai trò và tùy chọn người dùng (`deliveryChannels`) rồi gửi email, không phải sửa gì. Sinh viên chỉ nhận email cho 4 nhóm trọng yếu (N12); `ROLE_EVENTS` chỉ báo trong ứng dụng. Thành viên mới vào đội: dùng `buildTeamMemberJoinedEvent`.
- Logic Phiên ghép đội phải khớp `docs/design/06-phien-ghep-doi-test-cases.md`; thêm test theo mã test case trong tài liệu đó.
- Kiểm tra: `pnpm --filter @ud-nexus/core test`.
