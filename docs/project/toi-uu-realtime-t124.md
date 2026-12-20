# Tối ưu realtime theo kiểm thử tải (T-124)

Báo cáo tiếp theo [kiểm thử tải WebSocket T-087](kiem-thu-tai-websocket-t087.md). Cùng trình chạy, cùng cấu hình: giữ tải 60 giây, gửi tin mỗi 5 giây, đồng bộ giờ mỗi 10 giây.


## Nguyên nhân

Hồ sơ CPU 30 giây của Realtime ở 1.000 phiên trước khi sửa: chỉ 4,7% thời gian rảnh. Prisma client chiếm khoảng 35%, `pg` khoảng 10%, ghi socket tới PostgreSQL (`writev`) 13,6%. Độ trễ event loop trung bình 12 ms, không có tác vụ dài, nên tiến trình bão hòa vì khối lượng việc chứ không vì một lệnh chặn.

Mỗi `send_message` chạy 8 truy vấn: tra quyền 3, tư cách trong phòng 2, người gửi 2, lưu tin 1. Mỗi `sync_time` chạy 5. Prisma tách mỗi quan hệ thành một truy vấn riêng. Ở 1.000 phiên, nhu cầu khoảng 2.100 truy vấn mỗi giây, cao hơn năng lực khoảng 1.750 tps đo được. Hàng đợi dồn lên, nên P95 tăng theo thời gian giữ tải.

Trình chạy cũng có hai lỗi làm sai điều kiện đo: phòng thử tải cũ còn mở trong 55 phút (`drop_rooms` bị quét tuần tự 11.538 lần) và độ lệch k6 bằng 0 gây một lần rớt giả. Hai lỗi này được sửa ở #87, xem mục *Sửa trình chạy* trong báo cáo T-087.

## Thay đổi vòng 1

- Luật phạm vi hệ thống không tra quyền theo đơn vị, vì `decideAccess` không dùng dữ liệu này (`access.ts`).
- Tra phiên kèm người dùng bằng một truy vấn JOIN (`session-lookup.ts`).
- Tra tư cách trong phòng bằng một truy vấn JOIN, giữ nguyên điều kiện (`packages/db/src/drop-room.ts`).
- Tra người gửi và chấp thuận CHAT_HISTORY trong một truy vấn. Điều kiện vẫn lấy từ `activeChatHistoryConsentFilter` (`drop/store.ts`).
- Đo trên trình chạy đã sửa ở #87: đóng phòng thử tải còn mở trước mỗi mức, k6 dùng độ lệch tối thiểu 1 ms.

Sau khi sửa, `send_message` còn 4 truy vấn, `sync_time` còn 2. Phiên bị thu hồi vẫn bị chặn ở sự kiện kế tiếp vì không thêm bộ nhớ đệm nào.

## Đo lại vòng 1

Ba lượt liên tiếp, mỗi lượt chạy `pnpm --filter @ud-nexus/realtime load:ws --levels 100,250,500,1000 --out load/out/t124-clean-N` trên bản build có các thay đổi trên. Cấu hình giống lần đo đầu: giữ tải 60 giây, gửi tin mỗi 5 giây, đồng bộ giờ mỗi 10 giây. Cột chuyển tin là độ trễ tin tới người kia.

| Lượt | Mức | Sẵn sàng P95 (ms) | Chuyển tin P50 / P95 / P99 (ms) | Rớt | CPU / RSS Realtime | Redis bộ nhớ / client | PG kết nối / tps |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 100 | 21 | 17 / 22 / 36 | 0 | 52% / 154 MB | 28,0 MB / 3 | 9 / 324 |
| 1 | 250 | 108 | 18 / 56 / 101 | 0 | 118% / 207 MB | 28,6 MB / 3 | 12 / 733 |
| 1 | 500 | 57 | 17 / 107 / 280 | 0 | 103% / 214 MB | 33,3 MB / 3 | 12 / 1.147 |
| 1 | 1.000 | 122 | 18 / **149** / 309 | 0 | 101% / 222 MB | 33,8 MB / 3 | 12 / 1.592 |
| 2 | 100 | 20 | 17 / 26 / 57 | 0 | 60% / 167 MB | 34,0 MB / 3 | 7 / 325 |
| 2 | 250 | 59 | 17 / 42 / 667 | 0 | 126% / 208 MB | 34,6 MB / 3 | 12 / 822 |
| 2 | 500 | 65 | 15 / 24 / 58 | 0 | 100% / 222 MB | 35,9 MB / 3 | 12 / 1.198 |
| 2 | 1.000 | 342 | 21 / **567** / 772 | 0 | 105% / 355 MB | 38,4 MB / 3 | 12 / 1.462 |
| 3 | 100 | 39 | 19 / 68 / 109 | 0 | 54% / 155 MB | 38,7 MB / 3 | 11 / 293 |
| 3 | 250 | 59 | 16 / 45 / 132 | 0 | 97% / 207 MB | 39,2 MB / 3 | 12 / 795 |
| 3 | 500 | 67 | 16 / 42 / 101 | 0 | 102% / 221 MB | 40,5 MB / 3 | 12 / 1.148 |
| 3 | 1.000 | 392 | 21 / **741** / 917 | 0 | 99% / 365 MB | 43,1 MB / 3 | 12 / 1.500 |

Cả ba lượt không có kết nối rớt, không ACK quá hạn, mọi phiên xác thực và vào phòng. P95 ở mức 1.000 giảm từ 6.155–18.076 ms xuống 149–741 ms. Chỉ lượt 1 đạt ngưỡng dưới 500 ms, nên sau vòng 1 T-124 chưa đạt tiêu chí ba lượt liên tiếp.

Trước ba lượt này còn một lượt đo khi trình chạy chưa đóng phòng cũ và chưa sửa k6. Lượt đó đạt P95 356 ms ở 1.000 phiên. Không tính lượt này vào chuỗi vì điều kiện đo khác.

## Điều kiện máy vòng 1

Máy không sạch:

- Container `ud17-pg` dùng chung với CSDL của các phiên làm việc khác. Trước khi đo, CPU của container đã khoảng 26%. Ở mức 1.000, đỉnh CPU của container lên 140–254%.
- Trong lúc đo, một phiên khác chạy `vitest` tích hợp của Web.
- CPU toàn máy lấy mẫu mỗi 10 giây có trung bình 39%, 9 trên 99 mẫu từ 90% trở lên.

Ở mức 1.000, Realtime vẫn dùng khoảng 100% một lõi, nên biên còn mỏng và P95 dao động theo tải nền. Cần đo lại trên môi trường dành riêng: PostgreSQL riêng, không chạy kiểm thử khác cùng lúc.

## Vòng 2: vào phòng, vòng quét và pool kết nối

Đếm truy vấn từng thao tác trên CSDL t87:

- Một lượt `join_room` tốn 16 truy vấn. Snapshot phòng tốn 5 truy vấn và chạy hai lần: một lần cho người vào, một lần khi phát `room_state`. Danh sách tin tốn 2 truy vấn. Thêm 2 truy vấn gỡ mốc giữ chỗ và kiểm lại tư cách, dù người vào không ở trạng thái giữ chỗ.
- Vòng quét mỗi giây và mỗi 10 giây tốn 1–4 truy vấn mỗi giây. EXPLAIN ANALYZE trên 16.020 người tham gia và 8.010 phòng cho tổng khoảng 12 ms PostgreSQL mỗi giây, so với khoảng 1.000 truy vấn mỗi giây của tin nhắn. Vòng quét không phải nút thắt nên không thêm chỉ mục, không đổi schema.

Thay đổi:

- Snapshot phòng và danh sách tin, mỗi thứ còn một truy vấn (`packages/db/src/drop-room.ts`). Dữ liệu trả ra giống bản cũ trên 120 phép so sánh. Riêng thứ tự người trong phòng nay theo thời điểm vào phòng; bản cũ không xác định thứ tự này.
- `join_room` chỉ gỡ mốc giữ chỗ và kiểm lại tư cách khi người vào đang giữ chỗ (`drop/namespace.ts`). Người không giữ chỗ chỉ bị ghi `left_at` sau ít nhất 60 giây. Mốc do tab khác vừa ghi được gỡ khi lượt đó thấy socket mới, chậm nhất ở vòng quét kế tiếp.

Sau hai thay đổi này, `join_room` còn 5 truy vấn kể cả lượt phát `room_state`. Ba lượt đo: ở các mức 100–500, P95 còn 22–29 ms và CPU ở mức 500 giảm từ khoảng 102% xuống 82–90%. Ở mức 1.000 kết quả lưỡng cực: P95 lần lượt 2.082, 97 và 937 ms, dù CPU Realtime chỉ 70–105%.

Cắm công cụ chẩn đoán theo từng giây vào Realtime để tách nguyên nhân. Ở lượt tệ, event loop vẫn bình thường, độ trễ trung bình 5–8 ms. Nhưng hàng đợi lấy kết nối của pool `pg` lên tới 404 yêu cầu, P95 thời gian chờ 559 ms, đúng lúc cuối giai đoạn tăng tải, khi vào phòng và tin nhắn chồng lên nhau. Pool mặc định của `pg` chỉ có 10 kết nối. Với khoảng 1.100 truy vấn mỗi giây, mỗi truy vấn phải xong dưới 10 ms; PostgreSQL trong Docker chậm đi chút ít là hàng đợi bùng lên. Ở lượt tốt, hàng đợi chỉ lên 10 trong chốc lát.

Thêm `REALTIME_DB_POOL_MAX`, mặc định 20, từ 1 đến 100. `createPrismaClient` nhận thêm tùy chọn `maxConnections`. Tổng pool của Web, Worker và mọi tiến trình Realtime phải nhỏ hơn `max_connections` của PostgreSQL.

## Đo lại vòng 2

Ba lượt liên tiếp: `pnpm --filter @ud-nexus/realtime load:ws --levels 100,250,500,1000 --out load/out/t124-pool-N`, cùng cấu hình với các lần trước.

| Lượt | Mức | Sẵn sàng P95 (ms) | Chuyển tin P50 / P95 / P99 (ms) | Rớt | CPU / RSS Realtime | Redis bộ nhớ / client | PG kết nối / tps |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 100 | 18 | 17 / 23 / 30 | 0 | 38% / 158 MB | 65,3 MB / 3 | 8 / 132 |
| 1 | 250 | 46 | 16 / 26 / 44 | 0 | 88% / 211 MB | 65,9 MB / 3 | 16 / 348 |
| 1 | 500 | 35 | 17 / 26 / 60 | 0 | 103% / 224 MB | 67,2 MB / 3 | 21 / 566 |
| 1 | 1.000 | 141 | 23 / **148** / 281 | 0 | 106% / 227 MB | 69,8 MB / 3 | 21 / 1.186 |
| 2 | 100 | 21 | 17 / 23 / 30 | 0 | 38% / 157 MB | 70,0 MB / 3 | 5 / 142 |
| 2 | 250 | 28 | 17 / 27 / 54 | 0 | 85% / 206 MB | 70,6 MB / 3 | 18 / 346 |
| 2 | 500 | 96 | 18 / 71 / 242 | 0 | 100% / 227 MB | 71,8 MB / 3 | 21 / 592 |
| 2 | 1.000 | 39 | 17 / **43** / 109 | 0 | 94% / 220 MB | 74,4 MB / 3 | 21 / 1.153 |
| 3 | 100 | 20 | 17 / 23 / 32 | 0 | 36% / 156 MB | 74,6 MB / 3 | 7 / 127 |
| 3 | 250 | 22 | 16 / 23 / 33 | 0 | 68% / 207 MB | 75,2 MB / 3 | 7 / 368 |
| 3 | 500 | 36 | 16 / 55 / 98 | 0 | 86% / 226 MB | 76,5 MB / 3 | 21 / 610 |
| 3 | 1.000 | 58 | 17 / **44** / 107 | 0 | 94% / 221 MB | 79,1 MB / 3 | 21 / 1.159 |

**Ba lượt liên tiếp đạt P95 dưới 500 ms ở 1.000 kết nối: 148, 43 và 44 ms.** Không có kết nối rớt, không ACK quá hạn, mọi phiên xác thực và vào phòng. P95 của `sync_time` ở mức 1.000 là 61, 18 và 17 ms. Ở mức 1.000, đỉnh CPU của container PostgreSQL là 121–155% và của Redis là 18–88%.

Điều kiện máy vòng 2: không có kiểm thử nặng nào khác chạy cùng lúc. CPU toàn máy lấy mẫu mỗi 10 giây có trung bình 24%, không mẫu nào từ 90% trở lên. `ud17-pg` vẫn là container dùng chung với CSDL của các nhánh khác, nhưng lúc bắt đầu đo chỉ dùng 0,09% CPU. Đây vẫn là máy phát triển, không phải môi trường tải riêng. Realtime vẫn dùng khoảng 100% một lõi ở mức 500–1.000, nên cần đo lại trên staging trước khi kết luận năng lực production.

Dữ liệu vòng 1 (`t124-clean-*`) đã bị xóa khỏi `load/out/`, chỉ còn các số trong báo cáo này. Dữ liệu vòng 2 nằm ở `apps/realtime/load/out/t124-pool-{1,2,3}/`.

## Kiểm tra lại ngày 20/12/2026 trên bản ghép develop

Ở WS-04, mỗi lần gửi chỉ ghi một tin. Thay `createMany` bằng một câu lệnh
`INSERT ... ON CONFLICT (id) DO NOTHING` để giảm thời gian giữ kết nối.
Khi gửi lại cùng ID, câu lệnh trả về 0 dòng mới và Realtime không phát lại tin.
Các bước kiểm tra thành viên, giờ thảo luận, quyền gửi, nội dung và tần suất vẫn giữ nguyên.

Đo trên `03eddfa` ghép `3fdebaf` cùng thay đổi cục bộ, dùng PostgreSQL và Redis riêng
trên máy phát triển. Chạy ba lượt nối tiếp với `WEB_ORIGIN=http://localhost:3000`
khớp Origin của k6, không bật công cụ đo nội bộ và không chạy kiểm thử nặng khác.

```powershell
pnpm --filter @ud-nexus/realtime load:ws --levels '100,250,500,1000' --redis-container fx316redis --pg-container fx316pg --out load/out/series1
```

Đổi thư mục đầu ra cho mỗi lượt. Bảng ghi P95 từ lúc gửi tới khi người kia nhận
(`ud_message_peer_ms`), làm tròn đến mili giây.

| Lượt | 100 kết nối | 250 kết nối | 500 kết nối | 1.000 kết nối |
| ---: | ----------: | ----------: | ----------: | ------------: |
| 1 | 27 | 26 | 29 | 74 |
| 2 | 29 | 27 | 28 | 151 |
| 3 | 29 | 29 | 37 | 104 |

Cả 12 phép đo đều đạt ngưỡng ổn định của k6. Tỷ lệ xác thực, vào phòng và gửi tin
đều đạt 100%, không lỗi WebSocket, rớt phiên hay ACK quá hạn. Ở 1.000 kết nối,
P99 giao tin lần lượt là 369, 362 và 260 ms. Cả ba lượt đạt mục tiêu P95 dưới 500 ms.

Lượt chẩn đoán trước khi sửa có công cụ đo và chạy cùng Compose nên không dùng
để tính mức cải thiện riêng của câu lệnh ghi. Kết quả này chỉ áp dụng cho môi trường cục bộ.

## Đo lại trên localhost ngày 20/12/2026

Bản 8d22116, k6 1.5.0, PostgreSQL 17 và Redis 8 trong hai container chỉ dùng cho
phép đo. Dùng CSDL t87, pool mặc định 20, tăng 50 kết nối mỗi giây ở mức 1.000,
giữ 60 giây. Dùng lệnh ở trên với --levels 1000 cho từng lượt riêng.
Đọc p95 của ud_message_peer_ms và số ACK quá hạn trong result-1000.json.

| Điều kiện | p95 giao tin (ms) | ACK quá hạn |
| --- | ---: | ---: |
| Chạy tăng dần, mức 1.000 | 222 | 0 |
| Cùng lúc kiểm thử Web, lượt 2 | 31.380 | 7.913 |
| Cùng lúc kiểm thử Web, lượt 3 | 19.295 | 6.211 |
| Sau khi kiểm thử Web kết thúc, lượt 1 | 78 | 0 |
| Sau khi kiểm thử Web kết thúc, lượt 2 | 47 | 0 |
| Sau khi kiểm thử Web kết thúc, lượt 3 | 133 | 0 |

Cả sáu lượt mở đủ 1.000 kết nối và không rớt phiên. Chỉ ba lượt đo riêng liên tiếp
được dùng để nghiệm thu ngưỡng dưới 500 ms. Hai lượt vượt ngưỡng cho thấy chỉ nhìn
trạng thái ổn định của phiên có thể bỏ sót độ trễ lớn. Chưa tách được nguyên nhân
giữa tiến trình phát tải, máy chủ và tài nguyên dùng chung. Không suy rộng tới staging.
