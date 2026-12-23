# Kiểm thử tải WebSocket (T-087)

Kịch bản k6 nói đúng giao thức Engine.IO v4 / Socket.IO v5 với namespace `/drop` của `apps/realtime`: mở WebSocket kèm cookie `ud_session`, nhận khung `open`, gửi `40/drop,`, chờ connect ack, `join_room`, rồi định kỳ `send_message` và `sync_time`, trả `pong` cho mọi `ping`. k6 chạy bằng image `grafana/k6:1.5.0`.

Chỉ chạy trên máy cục bộ. `run.mjs` từ chối khi `DATABASE_URL`, `REDIS_URL` hoặc `BIND_HOST` không phải localhost, hoặc CSDL không phải `t87`; `ws-load.js` từ chối `TARGET_URL` không phải localhost hay `host.docker.internal`. Không có biện pháp bảo mật nào của mã production bị nới: Realtime không giới hạn tần suất theo IP lúc bắt tay, giới hạn 1 tin/giây/tài khoản (WS-04) vẫn áp, nên mỗi người gửi 1 tin mỗi 5 giây.

## Chuẩn bị (một lần)

```bash
pnpm --filter @ud-nexus/db db:generate
pnpm --filter @ud-nexus/db db:migrate:deploy
pnpm --filter @ud-nexus/db db:seed
pnpm --filter @ud-nexus/realtime build
docker pull grafana/k6:1.5.0
```

`.env` của worktree trỏ CSDL `t87`, Redis `26087` và `REALTIME_PORT=31087`. Redis phải chạy trong container tên `ud17-redis-87` (đổi bằng `--redis-container`).

## Chạy

```bash
# Thử script ở mức nhỏ
pnpm --filter @ud-nexus/realtime load:ws --levels 10,100 --hold 45
# Đủ các mức 10, 100, 250, 500, 1000 (dừng ở mức đầu tiên mất ổn định)
pnpm --filter @ud-nexus/realtime load:ws
```

Mỗi mức: tạo dữ liệu tổng hợp (người dùng, phiên, đồng ý xử lý dữ liệu, phòng 1-1 mỗi phòng hai người; `fixtures.mjs`), khởi động một tiến trình realtime mới từ `dist/index.mjs`, chạy k6, lấy mẫu CPU/RSS của tiến trình, Redis và Postgres mỗi 5 giây, rồi dừng tiến trình. Kết quả ở `load/out/` (gitignore): `report.md`, `result-<mức>.json`, `samples-<mức>.json`, `k6-<mức>.log`. Tùy chọn: `--hold` (giây giữ kết nối, mặc định 60), `--ramp` (giây dàn kết nối, mặc định `max(5, mức/50)`).

## Chỉ số

- `ud_ws_opened`: WebSocket đã mở. `ud_session_ok` / `ud_session_ready_ms`: đã nhận connect ack của Socket.IO (phiên hoạt động). `ud_join_ok` / `ud_room_joined_ms`: đã vào phòng.
- `ud_message_peer_ms`: độ trễ gửi tin tới người kia trong phòng (P50/P95/P99); `ud_send_ack_ms`, `ud_message_echo_ms`, `ud_sync_ack_ms`.
- `ud_connect_error`, `ud_ws_error`, `ud_unexpected_close` (mất kết nối ngoài ý muốn), `ud_ack_timeouts`, `ud_pings_answered`.
- Ngưỡng dừng sớm: tỷ lệ phiên hoạt động dưới 95% sau 15 giây, hoặc số kết nối rớt vượt 2% số VU. Runner coi mức là mất ổn định nếu k6 thoát khác 0, phiên hoạt động dưới 99% hoặc có kết nối rớt.
- CPU/RAM Realtime, bộ nhớ và số kết nối Redis, số kết nối và giao dịch/giây của `t87` trên Postgres. CPU của container `ud17-pg` là của cả máy chủ dùng chung, chỉ để tham khảo.

## Đo tốc độ mở kết nối

`connect-load.mjs` mở nhiều WebSocket cùng lúc từ nhiều tiến trình, nhẹ hơn k6 nên đo được đợt dồn dập vài nghìn kết nối mỗi giây. Chỉ nhận địa chỉ localhost, trừ tên máy ghi rõ ở `--allow-host` (dùng cho container trong cùng mạng Docker).

```bash
node apps/realtime/load/connect-load.mjs --url http://127.0.0.1:31087 --fixtures <tệp> --count 10000 --rate 0 --hold 5 --procs 6
```

`--rate 0` là mở hết cùng lúc; `--join` thêm bước vào phòng. Tệp `--fixtures` là đầu ra của `fixtures.mjs`. Đọc `outcomes` trước khi đọc tốc độ: chỉ so các lượt có `ready` bằng `--count`. Kết quả tham chiếu ở [tối ưu kết nối Realtime](../../../docs/project/toi-uu-ket-noi-realtime.md).

Đo kèm khi các agent khác đang dùng máy sẽ lệch; chỉ lấy số chính thức khi máy rảnh. Kiểm tra giao thức: `pnpm --filter @ud-nexus/realtime test:load`.
