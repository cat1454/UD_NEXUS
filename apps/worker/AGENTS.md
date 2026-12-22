# apps/worker

Tiến trình chạy job nền trên BullMQ (Redis). Health check ở cổng 4002: `GET /health/live` và `GET /health/ready` (CSDL, Redis, Worker BullMQ).

- Thêm loại job mới bằng cách khai báo lược đồ dữ liệu (Zod) và hàm xử lý trong `src/job-registry.ts`. Hẹn giờ và dời job dùng `src/schedule.ts`, không tự gọi API BullMQ ở chỗ khác.
- Job phải chạy lại được an toàn: lỗi tạm thời thì để BullMQ thử lại, dữ liệu sai thì dùng `UnrecoverableError` để dừng hẳn.
- Hàm xử lý sự kiện Outbox đăng ký ở `src/index.ts` (Map `outboxHandlers`, khóa là `event_type`). `NOTIFY` (`src/notifications/notify.ts`, T-044) phục vụ mọi thông báo: ghi `notifications` IN_APP, gửi EMAIL theo `deliveryChannels` của `@ud-nexus/core`, chống trùng bằng UNIQUE (outbox_event_id, user_id, channel). Dòng EMAIL chỉ ghi sau khi SMTP đã nhận thư; việc đang gửi do lease của Outbox giữ. Giới hạn: Worker dừng đúng giữa lúc SMTP nhận thư và lúc ghi dòng thì thư đó được gửi lại chứ không mất. Worker cần `SMTP_HOST`, `MAIL_FROM` và `WEB_ORIGIN`; thiếu thì dừng khi khởi động.
- Web Push (T-085): `src/notifications/push-delivery.ts` chạy trước email trong cùng sự kiện `NOTIFY`. Ai nhận được push trên ít nhất một thiết bị thì không nhận thêm email; không có thiết bị, push lỗi hoặc chưa đặt `VAPID_*` thì gửi email nếu kênh email đang bật. Đăng ký trả 404/410 bị xóa. Không ghi `endpoint` hay khóa vào log. `endpoint` chỉ được trỏ tới máy chủ push trong `isPushServiceEndpoint` của `@ud-nexus/core` (chống SSRF).
- Công bố kết quả hẹn giờ (T-065): `src/results/publish-jobs.ts`. API-104 chỉ ghi `rounds.results_publish_at`; job `publish-results-sweep` (30 giây) và quét bù khi khởi động dựng delayed job `publish-results-<roundId>` từ CSDL. Job chỉ là tín hiệu: `publishDueRound` của `@ud-nexus/results-publisher` đọc lại trạng thái dưới khóa vòng nên job cũ, đổi giờ hay chạy lặp không công bố hai lần.
- Dọn dữ liệu hằng đêm (T-086, QT12, D15): `src/retention/purge-jobs.ts`, chạy 02:30 giờ Việt Nam và dọn bù khi Worker khởi động. Xóa tin ở ba bảng tin nhắn đã quá `purge_after`, giữ tin còn báo cáo `OPEN`/`AUTO_HIDDEN`, và xóa phiên đăng nhập đã hết hạn. Truy vấn theo lô nằm ở `packages/db/src/retention.ts`.
- Quy tắc nghiệp vụ đặt ở `packages/core`; ở đây chỉ điều phối và gọi các quy tắc đó.
- Health check `/health/ready` dùng `checkReadiness` và `withSingleFlight` trong `@ud-nexus/core`; tạo phép kiểm một lần khi khởi động để CSDL treo không làm dồn truy vấn.
- Gói `@ud-nexus/*` khai báo trong `devDependencies` vì tsdown gói chúng vào `dist`; thư viện bên ngoài dùng lúc chạy thì khai báo trong `dependencies`.
- Kiểm tra: `pnpm --filter @ud-nexus/worker test`. Test hàng đợi thật cần Redis và biến `REDIS_URL` (ví dụ `redis://localhost:6379`): `pnpm --filter @ud-nexus/worker test:integration`.
