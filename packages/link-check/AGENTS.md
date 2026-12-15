# packages/link-check

Bộ thực thi kiểm tra liên kết bài nộp phía máy chủ chống SSRF (`N08`, `QT8`, `T-057`) dùng chung cho `apps/web` (`T-058`) và `apps/worker` (`T-088`).

- Dựa trên các quy tắc thuần, danh sách tên miền cho phép và máy trạng thái kiểm tra ở `@ud-nexus/core`.
- Cung cấp lớp vận chuyển Node (`node:dns/promises` + `node:https`) ghim địa chỉ IP đã xác thực vào callback `lookup` của socket ở từng hop chuyển hướng, xác minh `socket.remoteAddress`, tắt tự động follow redirect, tắt connection reuse và giới hạn timeout 5 giây + dung lượng đọc tối đa 1 MB.
- Không import Next.js, Prisma, Redis hay BullMQ. Phía app (`apps/web`, `apps/worker`) tự đọc `submission_links`, gọi `verifySubmissionLinkWithNode` và cập nhật CSDL/thông báo.
- Xuất mọi API công khai qua `src/index.ts`.
- Kiểm tra: `pnpm --filter @ud-nexus/link-check test`.
