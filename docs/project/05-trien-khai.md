# 05 · Triển khai và vận hành

## Các môi trường

| Môi trường | Mục đích | Cách chạy | Dữ liệu | Đăng nhập |
|---|---|---|---|---|
| **Máy cá nhân** | Phát triển | `docker compose up` | Seed ĐHĐN mẫu | Đăng nhập giả lập |
| **CI** | Kiểm tra mọi PR | GitHub Actions, PostgreSQL và Redis dạng service container | Tạo mới mỗi lần chạy | Đăng nhập giả lập |
| **Staging** | Demo cuối tuần, kiểm thử tải, BTC dùng thử | Tự triển khai khi merge vào `develop` | Dữ liệu mẫu, xóa được | OAuth thật (ứng dụng OAuth riêng cho staging) |
| **Production** | Demo 09/01/2027 và cuộc thi thật sau đó | Triển khai thủ công từ tag trên `main` | Dữ liệu thật, có sao lưu | OAuth thật |

Biến môi trường mẫu nằm trong `.env.example`. Bí mật của staging và production lưu trong **GitHub Actions Secrets** (theo từng environment), không bao giờ commit vào repo.

## Hạ tầng đề xuất

Hệ thống có 3 tiến trình chạy liên tục (Web, Realtime với WebSocket, Worker với hàng đợi), nên **không hợp với hosting serverless** kiểu Vercel. Phương án mặc định:

- **Một VPS** (2 vCPU, 4 GB RAM là đủ cho Thí điểm) chạy cùng tệp Docker Compose với máy cá nhân, thêm reverse proxy **Caddy** để có HTTPS tự động.
- PostgreSQL và Redis chạy trong container trên cùng VPS, dữ liệu nằm trên volume riêng, sao lưu ra ngoài máy.
- Tệp dự thi (từ v1.0) lưu trên **kho lưu trữ đối tượng tương thích S3** (ví dụ Cloudflare R2), không lưu trong thư mục mã nguồn.

Lý do chọn và các phương án khác: xem [06 · Tradeoff](06-tradeoff.md).

## Quy trình CI/CD

```mermaid
flowchart LR
    PR[PR vào develop] --> CI[CI: lint, typecheck,<br/>migrate, build, test]
    CI -->|xanh + 1 review| M[Merge develop]
    M --> S[Tự triển khai staging]
    S --> R[Review tuần trên staging]
    R -->|phát hành| T[Merge develop → main,<br/>gắn tag vX.Y.Z]
    T --> P[Triển khai production<br/>thủ công, có người trực]
```

- CI chạy đúng 5 bước như đặc tả: cài đặt → kiểm tra tĩnh → migration → build → test.
- Workflow `plan-check` kiểm tra `plan.json` và `02-tasks.md` khi PR sửa thư mục `docs/project` hoặc `scripts/project`.
- Production chỉ triển khai từ tag, có người trực trong 1 giờ sau triển khai. **Không triển khai production trong ngày có Phiên ghép đội** (thứ Tư, Chủ nhật và 3 tối trước hạn chốt).

## Migration cơ sở dữ liệu

- Mọi thay đổi schema đi qua `prisma migrate`; không sửa tay trên production.
- Thay đổi phá vỡ tương thích theo kiểu **mở rộng → chuyển dữ liệu → thu hẹp** trong 2 lần phát hành (ví dụ thêm cột mới, chép dữ liệu, rồi mới xóa cột cũ ở lần sau).
- Chạy migration trên bản sao dữ liệu staging trước khi lên production.

## Sao lưu và khôi phục

- `pg_dump` hằng đêm, giữ 14 bản, lưu ra kho lưu trữ ngoài VPS và được mã hóa.
- Trước mỗi lần triển khai production: sao lưu thủ công.
- **Diễn tập khôi phục ít nhất 1 lần trước demo** (task T-113) và ghi lại thời gian khôi phục.

## Giám sát

- `GET /api/health/live` và `/api/health/ready` cho cả 3 tiến trình; Docker tự khởi động lại tiến trình không khỏe.
- Log có cấu trúc kèm Correlation ID (từ v1.0, task T-83); định danh người dùng trong log đã ẩn danh hóa.
- Một dịch vụ kiểm tra uptime miễn phí gọi `/api/health/ready` mỗi phút và báo vào nhóm chat khi lỗi.

## Phát hành

| Bản | Khi nào | Nội dung | Điều kiện |
|---|---|---|---|
| `v0.1.0` – MVP | 21/12/2026 trên staging | Luồng cuộc thi lõi | Đạt cổng Milestone 2 |
| `v0.x` | Mỗi cuối tuần trên staging | Kết quả của tuần | CI xanh |
| `v0.9.0` | 04/01/2027 trên production | Đủ 54 chức năng | Đạt cổng Milestone 3 |
| `v1.0.0` | 07/01/2027 (đóng băng tính năng) | Bản demo | Đạt kiểm thử chấp nhận; sau mốc này chỉ sửa lỗi |

Mỗi bản phát hành có ghi chú trong `CHANGELOG.md` và GitHub Release.

### Quay lại bản cũ

1. Triển khai lại tag trước đó (image Docker được gắn tag theo phiên bản).
2. Nếu bản mới có migration: chỉ quay lại khi migration theo kiểu mở rộng (không xóa dữ liệu). Nếu đã xóa cột thì khôi phục từ bản sao lưu ngay trước lúc triển khai.
3. Ghi biên bản sự cố ngắn vào một issue nhãn `type:bug`.

## Runbook đêm Phiên ghép đội (19:30 – 20:30)

| Giờ | Việc | Người |
|---|---|---|
| 19:30 | Kiểm tra `/api/health/ready`, dung lượng đĩa, số đăng ký phiên | TV1 |
| 19:45 | Nhắc lịch tự động đã gửi (nhắc trước 15 phút) | TV4 |
| 20:00 | Theo dõi số kết nối WebSocket, độ trễ, lỗi Worker | TV4 |
| 20:02 | Kiểm tra bước ghép phòng xong trong 30 giây | TV4 |
| 20:05 | Theo dõi đợt ghép bổ sung | TV4 |
| 20:15 | Kiểm tra báo cáo vi phạm mới, sẵn sàng tạm ẩn | TV3 hoặc người trực kiểm duyệt |
| 20:30 | Ghi số liệu phiên (số phòng, số đội được lập) vào issue theo dõi | TV4 |

Khi demo hoặc kiểm thử, BTC/Admin mở **phiên thử** (bắt đầu ngay, cùng thời lượng) thay vì chờ 20:00; các bước theo dõi giữ nguyên.

Nếu Realtime lỗi trước 20:00: hoãn phiên, hệ thống tự ghi quyền ưu tiên cho đợt sau, gửi thông báo cho người đã đăng ký.
