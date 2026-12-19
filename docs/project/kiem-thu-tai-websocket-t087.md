# T-087 · Kiểm thử tải WebSocket ngày 16/12/2026

**500 kết nối là mức cao nhất ổn định trong lần đo này.** Ở mức 1.000, cả 1.000 phiên Socket.IO đều xác thực và vào phòng. Một kết nối đóng ngoài dự kiến. Độ trễ chuyển tin tới người kia tăng từ 44 ms lên 6.155 ms ở P95 và từ 114 ms lên 6.263 ms ở P99.

## Cách đo

Máy Windows với AMD Ryzen 7 7840H, 16 luồng, 47,2 GiB RAM. Docker Desktop chạy Engine 29.10.1 với 16 CPU và 23,07 GiB RAM. Node 22.20.0, pnpm 11.8.0, k6 1.5.0. Realtime chạy từ bản build tại 39f4edd trên máy chủ local. k6, PostgreSQL và Redis chạy trên cùng máy qua Docker. Dùng riêng t87 và ud17-redis-87. Đây là máy phát triển, kết quả không dự báo năng lực production.

Làm theo [hướng dẫn chuẩn bị](../../apps/realtime/load/README.md), sau đó chạy từ gốc nhánh #87.

```sh
pnpm --filter @ud-nexus/realtime test:load
pnpm --filter @ud-nexus/realtime build
pnpm --filter @ud-nexus/realtime load:ws
```

Mỗi mức có tiến trình Realtime mới. Mỗi người dùng ảo giữ kết nối 60 giây sau khi bắt đầu, gửi tin mỗi 5 giây, đồng bộ giờ và trả pong. Lấy mẫu tài nguyên mỗi 5 giây. Đỉnh VU là số người dùng ảo chạy đồng thời. Số phiên và lượt vào phòng là số xác nhận thành công trong cả lượt. Mở WebSocket chưa đủ để tính một phiên Socket.IO.

| Mức | Tăng tải (s) | Đỉnh VU | Phiên | Vào phòng | Mở Engine.IO P95 / P99 (ms) | Sẵn sàng Socket.IO P95 / P99 (ms) | ACK quá hạn |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 10 | 5 | 10 | 10 | 10 | 16 / 20 | 68 / 102 | 0 |
| 100 | 5 | 100 | 100 | 100 | 8 / 13 | 19 / 52 | 0 |
| 250 | 5 | 250 | 250 | 250 | 19 / 37 | 54 / 102 | 0 |
| 500 | 10 | 500 | 500 | 500 | 13 / 30 | 44 / 94 | 0 |
| 1000 | 20 | 1000 | 1000 | 1000 | 14 / 32 | 649 / 734 | 0 |

## Độ trễ và tài nguyên

| Mức | WS mở | Phiên hoạt động | Vào phòng | Sẵn sàng p95 (ms) | Phát tin tới người kia p50/p95/p99 (ms) | Lỗi | Rớt | CPU / RSS realtime | Redis | PG kết nối / tps | Kết luận |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 10 | 10 | 100.00% | 100.00% | 68 | 24 / 33 / 49 | 0 | 0 | 21% / 142 MB | 1.8 MB / 3 | 5 / 62 | ổn định |
| 100 | 100 | 100.00% | 100.00% | 19 | 20 / 29 / 38 | 0 | 0 | 53% / 189 MB | 2.1 MB / 3 | 8 / 424 | ổn định |
| 250 | 250 | 100.00% | 100.00% | 54 | 22 / 32 / 51 | 0 | 0 | 118% / 269 MB | 2.8 MB / 3 | 12 / 1045 | ổn định |
| 500 | 500 | 100.00% | 100.00% | 44 | 22 / 44 / 114 | 0 | 0 | 108% / 219 MB | 4.2 MB / 3 | 12 / 1593 | ổn định |
| 1000 | 1000 | 100.00% | 100.00% | 649 | 4259 / 6155 / 6263 | 0 | 1 | 122% / 472 MB | 7.0 MB / 3 | 12 / 2003 | MẤT ỔN ĐỊNH |

CPU Realtime tính theo lõi, nên có thể vượt 100%. Redis ghi đỉnh bộ nhớ và số client. PostgreSQL ghi đỉnh kết nối và giao dịch mỗi giây. Cột lỗi đếm lỗi WebSocket và xác thực, tách khỏi số lần rớt. Không có ACK quá hạn ở cả năm mức.

k6 thoát 0 ở mức 1.000 vì chưa chạm ngưỡng dừng khẩn. Trình chạy đánh giá ổn định khi ít nhất 99% phiên hoạt động, không có kết nối rớt ngoài dự kiến và k6 qua các ngưỡng. Một lần rớt làm mức 1.000 không đạt. Chưa đủ dữ liệu để quy nguyên nhân cho một dịch vụ cụ thể. Chỉ đo một lượt mỗi mức. Chưa tối ưu theo T-124.

Dữ liệu đo nằm trong `apps/realtime/load/out/` sau khi chạy. Chỉ chia sẻ các bản tóm tắt, mẫu tài nguyên và log đã kiểm tra. Không chia sẻ tệp fixtures có thông tin phiên.

## Đo lại ngày 16/12/2026

Đã build lại Realtime và chạy `pnpm --filter @ud-nexus/realtime load:ws --levels 100,250,500,1000 --out load/out/recheck-17` trên worktree #87. Tất cả phiên xác thực và vào phòng. Không có kết nối rớt ngoài dự kiến trong lượt này.

| Mức | P95 chuyển tin (ms) | P99 chuyển tin (ms) | Rớt |
| ---: | ---: | ---: | ---: |
| 100 | 32 | 41 | 0 |
| 250 | 89 | 440 | 0 |
| 500 | 659 | 1.130 | 0 |
| 1.000 | 18.076 | 18.290 | 0 |

Lượt này chạy cùng thời điểm với một số kiểm tra cục bộ. Kết quả không dùng để quy nguyên nhân hoặc so sánh tốc độ trực tiếp với lần đo đầu. Tối ưu và đo lại trong môi trường dành riêng cho kiểm thử tải nằm ở #124. Ngưỡng vẫn là P95 dưới 500 ms ở 1.000 kết nối.

## Sửa trình chạy

Hai lỗi của trình chạy làm sai điều kiện đo:

- Phòng thử tải của mức và lượt trước vẫn ở trạng thái DISCUSSING. Tiến trình Realtime mới phải quét các phòng đó, đánh dấu mất kết nối và gửi gợi mở ngay trong lúc đo. Trình chạy nay kết thúc mọi phòng thử tải còn mở trước mỗi mức (`closeLoadRooms` trong `fixtures.mjs`).
- Kịch bản k6 tính độ lệch thời điểm gửi bằng `Math.floor(Math.random() * 5000)`, có thể bằng 0. k6 ném lỗi với `setTimeout(0)`, người dùng ảo dừng và socket bị tính là một lần rớt. Lần rớt duy nhất ở mức 1.000 trong lần đo đầu là lỗi này. Độ lệch nay luôn từ 1 ms.
