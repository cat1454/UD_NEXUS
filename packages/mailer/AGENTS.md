# packages/mailer

Mailer SMTP dùng chung cho Web và Worker qua `nodemailer` (T-020, T-044).

- Cung cấp hàm đọc cấu hình SMTP (`readSmtpConfig` trong `src/config.ts`), tạo kết nối gửi thư (`createSmtpMailer`) và hàm dựng/gửi mẫu email giao dịch (`src/mailer.ts`, escape HTML, không đưa mã OTP nhạy cảm lên tiêu đề thư). Local và CI gửi vào Mailpit; staging và production chỉ đổi biến môi trường, không sửa mã.
- `sendNotificationEmail` gửi thư thông báo (T-044). Ký DKIM trong ứng dụng là tùy chọn: đặt đủ ba biến `MAIL_DKIM_DOMAIN`, `MAIL_DKIM_SELECTOR`, `MAIL_DKIM_PRIVATE_KEY` (PEM viết một dòng, xuống dòng ghi `\n`) hoặc bỏ trống cả ba khi nhà cung cấp tự ký. SPF và DMARC là bản ghi DNS của tên miền gửi, không có biến trong ứng dụng.
- Không import Next.js, Prisma (`@ud-nexus/db`), Redis hay BullMQ; không truy cập CSDL, không tự sinh mã OTP, kiểm quyền hay giới hạn tốc độ. Phía app tự kiểm tra quy tắc nghiệp vụ rồi truyền dữ liệu vào hàm gửi thư.
- Xuất mọi API công khai qua `src/index.ts`. App không import đường dẫn sâu như `@ud-nexus/mailer/src/...`.
- Biến môi trường: bắt buộc `SMTP_HOST`, `MAIL_FROM`; tùy chọn `SMTP_PORT` (mặc định `1025`), `SMTP_SECURE` (`"true"` hoặc `"false"`), và cặp `SMTP_USER` + `SMTP_PASS` (phải đặt đủ cả hai hoặc bỏ trống cả hai khi dùng Mailpit).
- Kiểm tra: `pnpm --filter @ud-nexus/mailer test`.
