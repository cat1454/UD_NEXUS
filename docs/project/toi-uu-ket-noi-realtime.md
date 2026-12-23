# Tối ưu tốc độ kết nối Realtime

Đo ngày 23/12/2026, nối tiếp [T-087](kiem-thu-tai-websocket-t087.md) và [T-124](toi-uu-realtime-t124.md). Hai lần trước đo độ trễ tin nhắn khi 1.000 người vào dần. Lần này đo lúc nhiều người mở kết nối cùng một thời điểm, như giờ mở Phiên ghép đội.

## Kết quả

10.000 người mở kết nối cùng lúc, đã xác thực phiên, Realtime dùng 4 nhân CPU, mỗi bản đo ba lượt:

| Bản | Vào được | Thời gian | Kết nối mỗi giây |
| --- | ---: | ---: | ---: |
| Trước | 8.025–9.469 | 16–19 giây | 446–540 |
| Sau, 1 tiến trình | 10.000 | 6,0–7,7 giây | 1.294–1.681 |
| Sau, 4 tiến trình | 10.000 | 2,2–3,2 giây | 3.128–4.509 |

Chưa đạt 10.000 kết nối **mỗi giây**. Với 12 tiến trình trên 12 nhân, mức cao nhất đo được là khoảng 5.000. Bộ phát tải trên cùng máy cũng chỉ mở được 7.700–10.000 kết nối mỗi giây tới một máy chủ rỗng, nên máy này không đủ để kiểm chứng mốc đó.

Kết nối rồi vào phòng ngay (nặng hơn vì phải đọc phòng, tin cũ và báo cho người kia):

| Bản | Người | Vào được | Thời gian |
| --- | ---: | ---: | ---: |
| Trước | 3.000 | 2.940 | 19,9 giây |
| Sau, 1 tiến trình | 3.000 | 3.000 | 16,7 giây |
| Sau, 4 tiến trình | 3.000 | 3.000 | 7,4 giây |
| Sau, 4 tiến trình | 10.000 | 10.000 | 17,1 giây |

Độ trễ tin nhắn ở 1.000 người (k6, giữ 40 giây): P95 tới người kia là 30 ms với 1 tiến trình và 16 ms với 4 tiến trình, không rớt kết nối nào. Mốc của T-124 là 43–148 ms, đo trong điều kiện khác nên chỉ để tham khảo.

## Nguyên nhân và cách sửa

- **Hàng đợi kết nối của hệ điều hành chỉ 511 chỗ.** Đợt dồn làm rơi gói bắt tay TCP, máy khách phải chờ 1, 3, 7 rồi 15 giây mới thử lại. Tăng lên 4.096.
- **Mỗi lần bắt tay chạy một truy vấn tra phiên.** Các lần tra gần nhau được gộp thành lô: 10.000 người còn khoảng 640 giao dịch. Người vào lẻ vẫn được tra ngay. Không lưu đệm, nên phiên bị thu hồi vẫn bị từ chối.
- **PostgreSQL lập lại kế hoạch cho từng truy vấn.** Bật prepared statement cho Realtime, CPU PostgreSQL giảm từ khoảng 200% xuống 54% trong bài đo vào phòng.
- **Ghi nhật ký từng dòng.** Dòng `info` được gộp, mỗi lần ghi tối đa 4 KB để nhiều tiến trình không ghi lẫn vào nhau.
- **Chỉ dùng một nhân CPU.** Thêm `REALTIME_PROCESSES`. Trên Linux mỗi tiến trình có hàng đợi kết nối riêng (`SO_REUSEPORT`).
- **Vào phòng đọc CSDL lặp lại.** Gộp tư cách thành viên vào lần đọc phòng, và bỏ lượt phát trạng thái phòng bị trùng.
- **nginx thiếu chỗ.** Mỗi kết nối chiếm hai socket. Với giới hạn mềm 1.024 tệp mở của Docker, bản cũ chỉ cho 2.016 trên 5.000 người vào. Nâng `worker_connections`, thêm `worker_rlimit_nofile` và giảm bộ đệm của WebSocket.

## Bật nhiều tiến trình

Mặc định là một tiến trình để vừa máy 8 GB. Khi máy có thêm RAM, đặt:

```dotenv
REALTIME_PROCESSES=4
REALTIME_DB_POOL_MAX=10
REALTIME_MEM_LIMIT=1g
```

| Kết nối | Realtime | nginx |
| ---: | --- | --- |
| 5.000 | 1 tiến trình, đỉnh 212 MB | chạm trần 128 MB nhưng không rớt người nào |
| 10.000 | 1 tiến trình, đỉnh 257 MB (chạm trần 256 MB) | đỉnh 285–319 MB, cần 512 MB |
| 10.000 | 4 tiến trình, đỉnh 822–907 MB | đỉnh 311–319 MB, cần 512 MB |

Với giới hạn 128 MB, nginx hết bộ nhớ ở 10.000 kết nối và làm rớt khoảng một phần tư số người. Trước khi mở phiên trên 5.000 người ở staging, tăng `mem_limit` của nginx và kiểm RAM còn trống.

Giữ `REALTIME_PROCESSES × REALTIME_DB_POOL_MAX` cộng pool của Web và Worker dưới `max_connections` của PostgreSQL (mặc định 100). Một tiến trình chết thì được mở lại sau 1 giây; người đang nối vào tiến trình đó sẽ tự nối lại.

## Giới hạn của phép đo

- Bộ phát, PostgreSQL, Redis và Realtime cùng nằm trên một máy Ryzen 7 7840H (Docker 16 luồng, 23 GB RAM). Số trên máy staging sẽ thấp hơn.
- Không thử tải trên staging, cũng chưa đo qua Cloudflare Tunnel hay proxy của ĐHĐN.
- Qua nginx cùng 4 nhân với Realtime, 4 tiến trình đạt 1.700–1.900 kết nối mỗi giây.

## Tài liệu tham khảo

- [Socket.IO: Performance tuning](https://socket.io/docs/v4/performance-tuning/)
- [Socket.IO: Using multiple nodes](https://socket.io/docs/v4/using-multiple-nodes/): chỉ dùng WebSocket thì không cần sticky session.
- [Socket.IO: Memory usage](https://socket.io/docs/v4/memory-usage/)
