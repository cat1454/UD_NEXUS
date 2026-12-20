# T-116 · E2E Phiên ghép đội

Bộ này gọi HTTP của Next.js standalone, chạy handler ghép phòng và chốt kết quả của Worker, rồi đối chiếu PostgreSQL với Socket.IO và Redis Pub/Sub. Không cần trình duyệt, tài khoản demo hay OAuth. Gói test đứng riêng để không thêm phụ thuộc giữa ba app.

## Chạy từ gốc repo

Dùng Node theo `.nvmrc`, đặt `DATABASE_URL` và `REDIS_URL` trong môi trường trỏ tới PostgreSQL và Redis **riêng cho test**. Không dùng chung Redis với tiến trình Realtime khác vì Pub/Sub dùng chung tên kênh. Đặt `E2E_PORT` nếu cổng 4116 đang bận.

```sh
pnpm install --frozen-lockfile
pnpm turbo run build --filter=@ud-nexus/web
pnpm --filter @ud-nexus/drop-e2e --fail-if-no-match test:e2e
```

Build lại sau khi đổi Web hoặc gói dùng chung. CI dùng bản standalone vừa tạo ở job `build-test` và thêm `--reporter=junit --outputFile.junit=test-results/drop.xml`. Để kiểm tra thứ tự khác, thêm `--sequence.shuffle.tests --sequence.seed=116`.

## Mốc thời gian và dữ liệu

- API-88 mở phiên tại `2030-01-15T13:00:00Z`. Tiến trình Web chỉ giả lập `Date` qua `node:test`. Mỗi lần đổi giờ đều đợi Web xác nhận bằng IPC. Worker và Realtime nhận cùng mốc qua `now`. Timeout kết nối và TTL Redis dùng giờ thật.
- Test gọi trực tiếp job `drop-session-match` với seed 42 và kiểm tra giờ Worker yêu cầu hẹn lại. Phòng được ghi ở giây 120 và công bố ở giây 150. API-50 và WS-03 tính thời gian chọn từ giây 630. Đến giây 720, test đợi WS-11 và kiểm tra dữ liệu đã chốt trước khi gọi API-52 vì API này có thể tự chốt thay Worker.
- T-017 tạo schema tạm, chạy migration một lần, xóa dữ liệu sau từng ca và bỏ schema cuối bộ. Mỗi ca có node Realtime riêng, dọn socket và khóa Redis theo ID. Không cần khởi động Worker nền. Bộ tích hợp Worker kiểm tra riêng hàng đợi BullMQ.
- API-45 ẩn phiên thử. Ca E tạo thêm một phiên chính thức để đối chứng. Việc loại phiên thử khỏi thống kê N11 cần API của T-096.
