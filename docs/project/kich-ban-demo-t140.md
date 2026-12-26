# Kịch bản Demo 09/01/2027, Bộ Slide & Biên bản Diễn tập (T-140)

- **Task:** `T-140` · **Issue:** `#140` · **Milestone:** M4 · Ổn định & Demo
- **Phụ trách:** TV5 · Trần Hữu Đạt (`@tranhuudat1809-tech`)
- **Phụ thuộc:** `T-121` (`#121` — đã đóng, PR `#478`)
- **Ngày diễn tập & chốt tài liệu:** 26/12/2026 (trên nhánh `develop` commit `ec0f8c0e`)

---

## 1. Tổng quan buổi Demo & Phân vai 5 thành viên

Buổi demo ngày **09/01/2027** giới thiệu phiên bản **UD_NEXUS v1.0** — Hệ sinh thái Đổi mới Sáng tạo & Nghiên cứu Liên trường Đại học Đà Nẵng — theo định dạng chuẩn **15 phút trình bày + 5 phút Q&A** (có biến thể rút gọn **10 phút** nếu Hội đồng điều chỉnh thời lượng).

| Khung giờ (chuẩn 15') | Khung giờ (rút gọn 10') | Nội dung | Người phụ trách chính | Hỗ trợ / Chuyển màn |
|---|---|---|---|---|
| `00:00 – 05:30` | `00:00 – 03:30` | Trình chiếu Slide 1–9: bối cảnh, kiến trúc 3 tiến trình, quy tắc `QT1–QT17`, chuyển sang demo | **TV5** (Đạt) | **TV1** (Phú) chốt điểm kiến trúc |
| `05:30 – 07:00` | `03:30 – 04:30` | **Cảnh 1 · Khách:** Trang chủ, cổng 12 cuộc thi, chi tiết `BKSHARK 2027`, kết quả Lớp 1 | **TV4** (Thư) | **TV5** điều hướng |
| `07:00 – 09:30` | `04:30 – 06:30` | **Cảnh 2 · Sinh viên (`sv-dut`):** Hồ sơ 4 trục, Phiên ghép đội 12 phút, Kênh 7 ngày, Bảng tin & Kênh 72h | **TV1** (Phú) | **TV4** (Thư) Bảng tin |
| `09:30 – 11:00` | `06:30 – 07:30` | **Cảnh 3 · Đội thi & Nộp bài:** Đội đang tuyển, Đội Bách Việt AI (`QT3`), nộp bài đa phiên bản (`QT7/QT8`) | **TV2** (Tuyền) | — |
| `11:00 – 13:15` | `07:30 – 08:45` | **Cảnh 4 · Giám khảo & BTC:** Khai báo COI (`QT9`), mở phiếu chấm 60/40 đã khóa, xem bảng xếp hạng đã công bố (`QT10`), xuất Excel | **TV3** (Ngọc) | — |
| `13:15 – 15:00` | `08:45 – 10:00` | **Cảnh 5 · NCKH & Quản trị:** Đề tài NCKH/gợi ý, thẩm định đơn vị (`QT2`), kiểm duyệt (`QT11`), nhật ký (`A04`), thống kê | **TV5** (Đạt) | **TV1** (Phú) chốt Slide 12 |
| `15:00 – 20:00` | `10:00 – 15:00` | **Q&A Hội đồng** (Slide 10–12 + ngân hàng 8 câu hỏi mục 6) | **Cả nhóm** | **TV1** điều phối kỹ thuật |

---

## 2. Bộ tài liệu đi kèm

| Hạng mục | Đường dẫn | Ghi chú sử dụng |
|---|---|---|
| **Slide HTML offline (12 slide, 16:9)** | [`demo/slide-demo-ud-nexus-2027-01-09.html`](demo/slide-demo-ud-nexus-2027-01-09.html) | Tự chứa 100%, không cần Internet/CDN. Phím `←`/`→` chuyển slide, `G` xem lưới tổng quan, `S` bật/tắt ghi chú diễn giả |
| **Slide PDF dự phòng (12 trang, 16:9)** | [`demo/slide-demo-ud-nexus-2027-01-09.pdf`](demo/slide-demo-ud-nexus-2027-01-09.pdf) | Xuất trực tiếp từ bản HTML (`1280×720 px`), dùng khi máy chiếu không mở trình duyệt |
| **Video dự phòng quay thật (`1280×720`)** | [`demo/video-du-phong-demo-ud-nexus.webm`](demo/video-du-phong-demo-ud-nexus.webm) | Quay trọn vẹn 5 cảnh (28 màn hình; thời lượng chạy Playwright `01:58`, thời lượng tệp WebM `01:59.87`, HTTP 200, 0 lỗi 5xx/pageerror), mở sẵn trước giờ G |
| **Ảnh xem trước bộ slide** | [`evidence/t-140-slides-preview.png`](evidence/t-140-slides-preview.png) | Lưới tổng quan 12 slide (chế độ `G`) |
| **Ảnh minh chứng Bảng tin (`sv-dut`)** | [`evidence/t-140-demo-student-drop-feed.png`](evidence/t-140-demo-student-drop-feed.png) | `/feed` kèm đội thi & hạn chót thực tế |
| **Ảnh minh chứng chấm điểm 60/40 (`giam-khao`)** | [`evidence/t-140-demo-judge-60-40.png`](evidence/t-140-demo-judge-60-40.png) | Phiếu chấm `Khởi nghiệp Xanh Sinh viên 2026 · Vòng 1` |
| **Ảnh minh chứng kết quả BTC (`btc`)** | [`evidence/t-140-demo-organizer-results.png`](evidence/t-140-demo-organizer-results.png) | Bảng xếp hạng đã công bố `Giải thưởng Sáng tạo Khoa học Sinh viên 2026 · Vòng chung khảo` |
| **Ảnh minh chứng Thống kê Quản trị (`admin`)** | [`evidence/t-140-demo-research-admin.png`](evidence/t-140-demo-research-admin.png) | `/admin/stats` biểu đồ toàn ĐHĐN & nút Xuất Excel |

---

## 3. Checklist chuẩn bị trước giờ G (`T-60` → `T-0`)

### `T-60` · Khởi động hạ tầng & Dựng dữ liệu nền

**Chạy cục bộ (Docker Compose + `pnpm dev`):**

```bash
# 1. Hạ tầng: PostgreSQL 17, Redis 8, MinIO, Mailpit
docker compose up -d postgres redis minio minio-init mailpit

# 2. Áp migration và seed nền (9 trường, 16 tên miền, 11 tài khoản mẫu khi bật SEED_DEMO_ACCOUNTS=true)
pnpm --filter @ud-nexus/db db:migrate:deploy
SEED_DEMO_ACCOUNTS=true pnpm --filter @ud-nexus/db db:seed

# 3. Dựng đủ dữ liệu demo (12 cuộc thi, 34 đội, 32 bài nộp, 67 phiếu chấm, 26 kết quả, 5 bài đăng, 22 khung BKSHARK 2027)
ALLOW_DEMO_SEED=true SEED_DEMO_ACCOUNTS=true pnpm --filter @ud-nexus/db db:seed:demo -- --reset

# 4. Chạy 3 tiến trình ứng dụng
pnpm dev
```

**Chạy trên Staging:** Vào GitHub Actions → chạy tay workflow **`.github/workflows/seed-staging-demo.yml`** (tự sao lưu PostgreSQL trước khi seed; để trống `evening_drop_date` và `drop_date` để mở 13 khung tối nay `18:00–24:00` + 9 khung sáng mai `08:00–12:00` UTC+7). Lưu ý khóa an toàn trong `demo-student-flow.ts` **yêu cầu `ALLOW_DEMO_SEED=true` và từ chối chạy khi `WEB_ORIGIN` chứa `nexus.udn.vn`**.

### `T-02` · Mở phòng thử Phiên ghép đội ngay trước giờ chiếu (bắt buộc)

Phòng thử (`--with-live-room`) chỉ mở **15 phút thảo luận** và kết thúc chọn cuối phiên sau **18 phút** kể từ lúc chạy seed (`demo-student-flow.ts:2890–2896`). Nếu chạy sớm ở `T-10`, pha thảo luận sẽ hết ở `T+05` trong khi Cảnh 2 chạy `T+07:00 → T+09:30`. Vì vậy chạy lệnh dưới đây **ở `T-02` (ngay trước khi bắt đầu trình bày 1–2 phút)** — hoặc chạy lại sát trước Cảnh 2 — để pha thảo luận mở đến khoảng `T+13:00` (qua hết Cảnh 2):

```bash
ALLOW_DEMO_SEED=true SEED_DEMO_ACCOUNTS=true pnpm --filter @ud-nexus/db db:seed:demo -- --with-live-room
```

### `T-30` · Kiểm tra sức khỏe 3 tiến trình

```bash
curl -fsS http://localhost:3000/api/v1/health/ready
curl -fsS http://localhost:4001/health/ready
curl -fsS http://localhost:4002/health/ready
```

Cả 3 endpoint phải trả `HTTP 200`.

### `T-15` · Tài khoản demo, mã mời & lưu ý quan trọng từ diễn tập

| Tài khoản (`dev-login`) | Vai trò | Dùng cho cảnh | Lưu ý |
|---|---|---|---|
| `sv-dut` | Sinh viên Bách khoa (`DOMAIN_VERIFIED`) | Cảnh 2, Cảnh 3 | Đã có đội `Đội Bách Việt AI` (`ELIGIBLE`), `Đội Liên trường Xanh`, bài nháp v2, kênh kết nối `OPEN`/`REVEALED`, phòng thử đang mở |
| `sv-vku` | Sinh viên Việt - Hàn (`DOMAIN_VERIFIED`) | Ghép đội 2 tab (nếu demo live) | Mở ở cửa sổ ẩn danh thứ 2 khi muốn minh họa 2 sinh viên khác trường |
| `giam-khao` | Giám khảo Mẫu (`STAFF`) | Cảnh 4 | **Lưu ý COI:** Nếu DB cục bộ còn dữ liệu test E2E cũ chưa khai báo xung đột lợi ích (`QT9`), hệ thống sẽ hiện biểu ngữ nhắc khai báo. Nên dọn dữ liệu test cũ hoặc chọn đúng cuộc thi đã khai báo COI (VD: `Khởi nghiệp Xanh Sinh viên 2026 · Vòng 1`) |
| `btc` | Cán bộ BTC Mẫu (`STAFF`) | Cảnh 4, Cảnh 5 | **Lưu ý URL kết quả:** Màn hình `/organizer/competitions/[id]/results` bắt buộc kèm tham số `?roundId=<id>`. Vòng cần **ít nhất 2 bảng điểm đã khóa/đội** để hiển thị bảng xếp hạng |
| `admin` | Quản trị viên Mẫu (`ADMIN`) | Cảnh 5 | Truy cập `/admin`, `/admin/units`, `/admin/moderation`, `/admin/audit-logs`, `/admin/stats` |

**Mã mời đội thi nhanh (Crockford Base32):**
- `BK27SH` — Đội `BKSHARK Pioneer` (`BKSHARK 2027`, đang `RECRUITING`, nhập ở `/teams/join` để lên `ELIGIBLE`).
- `DN26A8` — `Đội B` (`Smart Da Nang Hackathon`, `RECRUITING`).
- `BK269H` — `Đội Bách Việt AI` (`UDN Startup & Innovation Challenge 2026`, `ELIGIBLE`, sẵn bài nộp nháp v2).

**Lưu ý lấy ID động ở Cảnh 4 (không dùng cứng UUID từ máy khác):**
Các cuộc thi trong `demo-competitions.ts` định danh bằng `slug` và sinh UUIDv7 mới theo từng lần seed. Ba UUID ghi ở biên bản mục 7 chỉ thuộc CSDL diễn tập ngày 26/12/2026. Trước giờ chiếu, mở trực tiếp từ giao diện:
- **Giám khảo (60/40):** vào `/judge/assignments` → lọc cuộc thi `Khởi nghiệp Xanh Sinh viên 2026` → bấm **Xem** ở một bài vòng `Vòng 1: Sơ loại ý tưởng`.
- **BTC (kết quả đã công bố):** vào `/organizer` → mở `Giải thưởng Sáng tạo Khoa học Sinh viên 2026` → chọn `Vòng chung khảo` (tự sinh URL kèm `?roundId=<id>`).

**Lưu ý nhỏ cho đội phát triển trước ngày demo 09/01:**
- Khi đang đăng nhập tài khoản `STAFF` (`btc`), truy cập `/research/topics` sẽ chuyển hướng sang `/lecturer/topics` (vẫn trả `HTTP 200`, đúng giao diện đề tài gợi ý cho giảng viên).
- Trên độ rộng `1280×720`, cột phải của bảng xếp hạng trong `/organizer/competitions/[id]/results` bị cắt nhẹ theo chiều ngang — nên thu gọn sidebar hoặc phóng khung trình duyệt ở `1366–1440 px` (hoặc cuộn ngang trong bảng) khi trình chiếu trực tiếp.
- Tránh để lẫn dữ liệu test E2E cũ (`Cuộc thi Luồng lõi E2E...`, `Cuộc thi Minh chứng T-080...`) trên máy/CSDL trình chiếu; nên dùng CSDL sạch rồi chạy duy nhất `db:migrate:deploy` + `db:seed` + `db:seed:demo`.

### `T-05` · Mở sẵn các cửa sổ trình chiếu

1. Tab 1: [`slide-demo-ud-nexus-2027-01-09.html`](demo/slide-demo-ud-nexus-2027-01-09.html) (chế độ toàn màn hình `F11`, kiểm tra phím `→`).
2. Tab 2: `http://localhost:3000/` (hoặc địa chỉ staging) để demo trực tiếp.
3. Cửa sổ/Tab dự phòng: [`video-du-phong-demo-ud-nexus.webm`](demo/video-du-phong-demo-ud-nexus.webm) đã tải sẵn ở đầu video, tắt thông báo máy tính (Do Not Disturb).
4. Cỡ chữ trình duyệt `100%` (khuyến nghị độ phân giải máy chiếu `1280×720` hoặc `1920×1080`).

---

## 4. Kịch bản chi tiết từng cảnh (`00:00` → `15:00`)

### Phần A · Trình bày Slide (`00:00` → `05:30`)

| Thời gian | Slide | Điểm nhấn chính cần nói |
|---|---|---|
| `00:00 – 00:45` | **Slide 1** (Trang bìa) | Giới thiệu tên đề tài **UD_NEXUS**, bài toán liên trường ĐHĐN (9 trường), phạm vi 6 tuần (`03/12/2026 → 09/01/2027`). |
| `00:45 – 01:45` | **Slide 2** (Bài toán & Nguyên tắc) | 4 nguyên tắc vận hành (đơn vị tự chủ, liên trường tùy chọn, miễn phí SV, bảo vệ danh tính & điểm). Chốt phạm vi **0 AI/LLM ở v1.0** để đảm bảo xác định, minh bạch. |
| `01:45 – 02:30` | **Slide 3** (Quy mô & Phạm vi) | 65 chức năng (49 Cơ bản + 16 Nâng cao), `QT1–QT17`, 169 API (Zod/OpenAPI), 57 bảng thiết kế (49 Prisma migrations). |
| `02:30 – 03:15` | **Slide 4** (Kiến trúc 3 tiến trình) | Monorepo: Web (`:3000`), Realtime Socket.IO (`:4001`), Worker BullMQ (`:4002`) dùng chung hàm thuần `packages/core`, PostgreSQL 17, Redis 8, MinIO S3. |
| `03:15 – 03:50` | **Slide 5** (Luồng lõi 1) | `QT1` (Google OIDC/OTP) → `QT2` (cây Đoàn/Hội, tự duyệt 15 ngày) → `QT3` (Crockford Base32) → `QT7/QT8` (đa phiên bản, kiểm PDF & chống SSRF). |
| `03:50 – 04:30` | **Slide 6** (Phiên ghép đội 12 phút) | 2 kiểu phòng (*1 vs 1* và *Đội vs 1 ứng viên*), 4 mảng tư duy, lọc nhận định xác định, đồng thuận song phương `QT5` và Kênh 7 ngày / Thẻ tổng kết. |
| `04:30 – 05:00` | **Slide 7** (Bảng tin & Kiểm duyệt) | 4 nhãn bình luận, kênh 1-1 `72h` + hạn mở danh tính `24h` (`REQUESTED`/`OPEN`/`REVEALED`), kiểm duyệt `QT11`, hạn chế ẩn danh 7 ngày. |
| `05:00 – 05:30` | **Slide 8–9** (Chấm thi, NCKH & Bản đồ Demo) | COI (`QT9`), chấm 60/40, công bố nguyên tử 2 lớp (`QT10`), NCKH `R01–R08` & Lab-to-Market 2 chiều (`R09–R10`), giới thiệu `db:seed:demo` và chuyển sang màn hình thật. |

### Phần B · Demo trực tiếp 5 cảnh (`05:30` → `15:00`)

| Cảnh & Giờ | Đường dẫn thật (đã kiểm chứng) | Thao tác trực tiếp & Lời dẫn | Quy tắc / Chức năng |
|---|---|---|---|
| **Cảnh 1 · Khách**<br />`05:30 – 07:00` | 1. `/`<br />2. `/competitions`<br />3. `/competitions/demo-bkshark-2027`<br />4. `/competitions/demo-udn-digital-impact-2026/results` | Cuộn trang chủ khách, mở danh sách 12 cuộc thi mẫu đủ 5 trạng thái. Mở chi tiết **BKSHARK 2027** để xem thể lệ & lịch thi. Mở kết quả công khai `UDN Digital Impact 2026` chỉ ra **Lớp 1 công khai chỉ hiện giải thưởng/thứ hạng, không lộ điểm chi tiết**. | `G01`, `G02`, `QT10` (Lớp 1) |
| **Cảnh 2 · Sinh viên (`sv-dut`)**<br />`07:00 – 09:30` | 1. `/home`<br />2. `/me`<br />3. `/drop`<br />4. `/drop/rooms/019b1000-0000-7000-8000-000000000912`<br />5. `/saved-connections/019b1000-0000-7000-8000-000000000931`<br />6. `/feed`<br />7. `/connections/019b1000-0000-7000-8000-000000000822` | Đăng nhập `sv-dut` qua `dev-login`. Mở `/me` giới thiệu **Hồ sơ năng lực tự tổng hợp & biểu đồ 4 trục tư duy**. Mở `/drop` cho thấy **22 khung giờ BKSHARK 2027** (`18:00–24:00` & `08:00–12:00`), vào phòng thử đang mở (bí danh ẩn danh). Mở kênh 7 ngày kèm Thẻ tổng kết. Sang `/feed` (5 bài đăng, bình luận đa nhãn) và mở kênh `OPEN` 72h minh họa cơ chế **cả hai cùng chọn mới mở danh tính**. | `U03`, `QT4`, `QT5`, `QT6`, `N01–N06` |
| **Cảnh 3 · Đội thi & Nộp bài**<br />`09:30 – 11:00` | 1. `/teams`<br />2. `/teams/recruiting`<br />3. `/teams/019b1000-0000-7000-8000-000000000501`<br />4. `/teams/019b1000-0000-7000-8000-000000000501/submissions/019b1000-0000-7000-8000-000000000301` | Xem danh sách đội của `sv-dut` và trang khám phá đội đang tuyển. Mở **Đội Bách Việt AI** (`ELIGIBLE`), nêu mã mời Crockford Base32 (`BK269H`). Mở màn hình soạn hồ sơ (nháp v2), chỉ ra lịch sử phiên bản, khóa trường tránh ghi đè, kiểm tra liên kết whitelist chống SSRF và kiểm cấu trúc PDF. | `QT3`, `QT7`, `QT8`, `U05–U08` |
| **Cảnh 4 · Giám khảo & BTC**<br />`11:00 – 13:15` | 1. `/judge/assignments`<br />2. `/judge/conflicts`<br />3. *(Chọn bài Vòng 1 Khởi nghiệp Xanh)*<br />4. `/organizer`<br />5. *(Chọn Vòng chung khảo Sáng tạo KHSV 2026, kèm `?roundId=`)*<br />6. `/organizer/stats` | Đăng nhập `giam-khao`, mở danh sách bài phân công (`SC-32`) và trang khai báo xung đột lợi ích (`QT9`). Mở phiếu chấm **60/40** đã khóa của `Khởi nghiệp Xanh Sinh viên 2026 · Vòng 1` (trái đọc đề tài, phải thang 1–10). Chuyển sang `btc`, mở cổng BTC, xem **bảng xếp hạng đã công bố** `Giải thưởng Sáng tạo Khoa học Sinh viên 2026 · Vòng chung khảo` (chỉ ra điểm TB, giải thưởng, nút **Xuất Excel**), sau đó lướt `/organizer/stats`. | `J01–J03`, `QT9`, `QT10`, `B01–B10`, `N11` |
| **Cảnh 5 · NCKH & Quản trị**<br />`13:15 – 15:00` | 1. `/research`<br />2. `/research/topics` *(tự chuyển `/lecturer/topics` với `STAFF`)*<br />3. `/admin`<br />4. `/admin/units`<br />5. `/admin/moderation`<br />6. `/admin/audit-logs`<br />7. `/admin/stats` | Giới thiệu luồng NCKH (`R01–R08`) và kho đề tài gợi ý từ giảng viên (`T-545`). Đăng nhập `admin`: duyệt cây đơn vị (`QT2`), xem hàng đợi kiểm duyệt (`QT11`), nhật ký kiểm toán bất biến (`A04`), kết thúc ở **`/admin/stats`** (biểu đồ toàn ĐHĐN & Xuất Excel) rồi quay về **Slide 10–12** để chốt số liệu và mở Q&A. | `R01–R10`, `QT2`, `QT11`, `A01–A04` |

---

## 5. Phương án dự phòng sự cố & Mốc thời gian Video dự phòng

**Quy tắc chuyển sang dự phòng (< 30 giây):**
- Nếu mạng phòng họp mất, container lỗi, hoặc một màn hình quay vòng tải quá **30 giây**, **không gỡ lỗi trực tiếp trước Hội đồng** — nói gọn: *"Để đảm bảo thời lượng, nhóm xin phát tiếp đoạn ghi hình thực tế từ buổi diễn tập trên bản `ec0f8c0e`."* và mở [`demo/video-du-phong-demo-ud-nexus.webm`](demo/video-du-phong-demo-ud-nexus.webm) đúng mốc thời gian bên dưới.
- Nếu trình duyệt lỗi khi mở slide HTML, chuyển ngay sang [`demo/slide-demo-ud-nexus-2027-01-09.pdf`](demo/slide-demo-ud-nexus-2027-01-09.pdf).
- Nếu lỗi khi chạy trực tiếp `localhost:3000`, thử chuyển sang môi trường Staging (hoặc ngược lại) trong tối đa 15 giây trước khi phát video.

**Bản đồ mốc thời gian thực tế trong `demo/video-du-phong-demo-ud-nexus.webm` (28 màn hình; Playwright chạy `01:58`, tệp WebM dài `01:59.87`):**

| Mốc thời gian | Cảnh | Nội dung ghi hình |
|---|---|---|
| `00:00 – 00:05` | Cảnh 1 | Trang chủ khách (`/`) |
| `00:05 – 00:10` | Cảnh 1 | Danh sách cuộc thi (`/competitions`) |
| `00:10 – 00:16` | Cảnh 1 | Chi tiết `BKSHARK 2027` (`/competitions/demo-bkshark-2027`) |
| `00:16 – 00:21` | Cảnh 1 | Kết quả công khai Lớp 1 (`UDN Digital Impact 2026`) |
| `00:21 – 00:24` | Cảnh 2 | Trang chủ sinh viên (`sv-dut`, `/home`) |
| `00:24 – 00:29` | Cảnh 2 | Hồ sơ năng lực 4 trục tư duy (`/me`) |
| `00:29 – 00:34` | Cảnh 2 | Lịch Phiên ghép đội `BKSHARK 2027` (`/drop`) |
| `00:34 – 00:38` | Cảnh 2 | Phòng thảo luận ẩn danh (phòng thử) |
| `00:38 – 00:43` | Cảnh 2 | Kết nối đã lưu 7 ngày & Thẻ tổng kết |
| `00:43 – 00:49` | Cảnh 2 | Bảng tin ý tưởng ẩn danh (`/feed`) |
| `00:49 – 00:55` | Cảnh 2 | Kênh kết nối 72 giờ (`OPEN`) |
| `00:55 – 00:58` | Cảnh 3 | Danh sách đội thi của tôi (`/teams`) |
| `00:58 – 01:01` | Cảnh 3 | Đội đang tuyển thành viên (`/teams/recruiting`) |
| `01:01 – 01:06` | Cảnh 3 | Không gian Đội Bách Việt AI (`QT3`) |
| `01:06 – 01:13` | Cảnh 3 | Soạn & nộp bài đa phiên bản (`QT7/QT8`) |
| `01:13 – 01:16` | Cảnh 4 | Danh sách bài được phân công (`SC-32`) |
| `01:16 – 01:19` | Cảnh 4 | Khai báo xung đột lợi ích (`QT9`) |
| `01:19 – 01:23` | Cảnh 4 | Chấm điểm bố cục 60/40 (`Khởi nghiệp Xanh · Vòng 1`) |
| `01:23 – 01:26` | Cảnh 4 | Cổng Ban Tổ Chức (`/organizer`) |
| `01:26 – 01:32` | Cảnh 4 | Công bố kết quả & Xuất Excel (`Sáng tạo KHSV 2026 · Vòng chung khảo`) |
| `01:32 – 01:36` | Cảnh 4 | Thống kê Ban Tổ Chức (`/organizer/stats`) |
| `01:36 – 01:39` | Cảnh 5 | Cổng Nghiên cứu Khoa học (`/research`) |
| `01:39 – 01:42` | Cảnh 5 | Đề tài gợi ý từ giảng viên (`/research/topics` → `/lecturer/topics`) |
| `01:42 – 01:45` | Cảnh 5 | Cổng Quản trị ĐHĐN (`/admin`) |
| `01:45 – 01:48` | Cảnh 5 | Quản lý cây đơn vị tổ chức (`/admin/units`) |
| `01:48 – 01:51` | Cảnh 5 | Hàng đợi kiểm duyệt (`/admin/moderation`) |
| `01:51 – 01:54` | Cảnh 5 | Nhật ký kiểm toán bất biến (`/admin/audit-logs`) |
| `01:54 – 01:58` | Cảnh 5 | Thống kê toàn hệ thống (`/admin/stats`; tệp WebM kết thúc ở `01:59.87` do phần đệm đóng ngữ cảnh ghi hình) |

---

## 6. Ngân hàng 8 câu hỏi Q&A Hội đồng

1. **Tại sao v1.0 không dùng AI/LLM cho Phiên ghép đội và lọc nhận định?**
   Chốt từ Milestone 1 (`docs/design/01-phan-tich-yeu-cau.md`, mục 1.2): lọc xác định (≥ 40 ký tự, chống trùng lặp, không chép đề, không số điện thoại/liên kết) đảm bảo **minh bạch, kiểm thử được, 0 chi phí API bên ngoài và không lộ dữ liệu sinh viên sang bên thứ ba**. Kiến trúc Worker tách rời cho phép bổ sung sau v1.0 nếu ĐHĐN có nhu cầu.

2. **Làm sao bảo vệ danh tính người dùng trước khi hai bên đồng ý (`QT5`)?**
   Dữ liệu phòng thảo luận (cả REST và Socket.IO) dựng từ danh sách trường cho phép (`buildDropRoomDetail`/`buildDropRoomState` trong `packages/core/src/drop/room-view.ts`), truy vấn phòng không đọc `user_id`, họ tên, email hay trường. Kết cục phòng là lựa chọn thấp hơn giữa hai bên (`REVEAL > SAVE_CONNECTION > END`). Xem báo cáo rà soát bảo mật `T-112` (trong phạm vi kiểm thử đã thực hiện).

3. **Chịu tải thực tế của Phiên ghép đội khi nhiều sinh viên vào cùng lúc 20:00?**
   Theo chuỗi đo cục bộ (tách rõ điều kiện từng lần): `T-087` (chưa tối ưu, 16/12) đạt P95 chuyển tin `6.155 ms` ở **lượt đầu** 1.000 phiên (1 lần rớt; lượt đo lại đạt `18.076 ms`, 0 rớt); `T-124` vòng 1 lượt tốt nhất `149 ms` (chưa đạt 3 lượt liên tiếp); **`T-124` vòng 2** (pool `20`, đạt 3 lượt liên tiếp) **`148 / 43 / 44 ms`**; báo cáo tối ưu kết nối (23/12, giữ 40 s, điều kiện đo khác) đạt **`30 ms`** (1 tiến trình) và **`16 ms`** (4 tiến trình). Với 4 tiến trình/4 nhân CPU, **10.000 kết nối WebSocket** xác thực kết nối trong **2,2–3,2 giây** (3.128–4.509 kết nối/giây), còn **kết nối và vào phòng** mất **17,1 giây**. *Lưu ý trung thực:* đây là kết quả đo cục bộ, cần đo lại trên máy chủ production ĐHĐN.

4. **Kiểm tra liên kết bài nộp và tệp PDF có an toàn trước SSRF và mã độc không?**
   `packages/link-check` chỉ cho HTTPS cổng 443, kiểm whitelist tên miền ở từng hop chuyển hướng (tối đa 3), chặn IP nội bộ/NAT64/6to4/ULA, ghim IP vào socket và giới hạn 5 s / 1 MB (**38/38 ca regression SSRF đạt** trong `T-112`). Với tệp PDF, hệ thống thay ClamAV bằng kiểm tra cấu trúc PDF trực tiếp ở Web (`ADR-53`), giúp giảm mạnh RAM container mà vẫn chặn tệp giả mạo.

5. **Nếu người chấm hoặc Quản trị ĐHĐN cố sửa điểm hay xem trái phép thì sao?**
   Quản trị ĐHĐN nằm ngoài cây đơn vị (`docs/project/12-van-hanh-he-thong.md`), chỉ hỗ trợ/tạm dừng đơn vị chứ **không có quyền sửa điểm, cuộc thi hay kết quả**. Mọi thao tác nhạy cảm (công bố kết quả, khóa điểm, duyệt đơn vị) đều ghi vào nhật ký kiểm toán bất biến `audit_logs` (`A04`). Khi khóa tài khoản (`SUSPENDED`), toàn bộ phiên Web và Socket.IO bị thu hồi ngay ở yêu cầu kế tiếp.

6. **Chuyển tiếp Lab-to-Market (`R09–R10`) khác gì so với đổi trạng thái một bản ghi?**
   Chuyển tiếp tạo **hồ sơ mới** ở phân hệ đích, chỉ lưu liên kết nguồn (`research_competition_links`) và giữ nguyên **quyền truy cập tách biệt** (`QT16–QT17`). Nhờ đó đội thi không tự động đọc được tài liệu nội bộ của đề tài NCKH gốc và ngược lại.

7. **Phương án sao lưu và khôi phục khi gặp sự cố CSDL?**
   Đã diễn tập thật trong `T-113` (`docs/project/05-trien-khai.md`): CSDL nguồn **`159 MB` trên đĩa** → bản sao lưu mã hóa **`10,35 MB`** (`10.352.980 byte`) mất **`10,7 giây`**; khôi phục sang CSDL mới mất **`7,2 giây` nạp dữ liệu** (**`9,3 giây` cả lệnh**). Đối chiếu khớp **số dòng `35/35` bảng**, và kiểm tra băm riêng cho `_prisma_migrations` (6 dòng), cột (357), ràng buộc (203), index (122) cùng các truy vấn nghiệp vụ.

8. **Dự án còn giới hạn gì và định hướng sau v1.0 là gì?**
   Chốt rõ trong phạm vi loại trừ v1.0: chưa nối API đào tạo từng trường, chưa đồng bộ điểm rèn luyện, chưa có Microsoft 365 theo tenant (v1.0 dùng Google OIDC + OTP email trường), chứng nhận (`T-118`) đang hoàn thiện, và Zalo OA/ZNS là tùy chọn. Về bảo mật (`T-112` §9–§11): các mục **`M-1`, `M-2`, `M-3`, `M-5` đã sửa**; `M-4` (fail-open khi Redis lỗi) và `L-1` được chấp nhận có điều kiện theo `ADR-28`, `L-2` và `L-3` được chấp nhận theo lý do riêng ghi ở `T-112` §9; `pnpm audit` sạch sau vá override `T-091` (23/12). Cấu hình Compose production (`docker-compose.production.yml`) đã có test config nhưng chưa triển khai chạy trên VM ĐHĐN.

---

## 7. Biên bản diễn tập kịch bản trọn vẹn (26/12/2026)

- **Phiên bản mã nguồn:** `origin/develop` tại commit `ec0f8c0e` (PR `#551`)
- **Nhánh làm việc:** `docs/140-demo-script-slides-backup-video` (worktree độc lập)
- **Môi trường chạy thật:** Docker Compose (`postgres:17`, `redis:8`, `minio`, `mailpit`) + `pnpm dev` (Web `:3000/api/v1/health/ready`, Realtime `:4001/health/ready`, Worker `:4002/health/ready` — cả 3 đều trả `HTTP 200`)
- **Dữ liệu nạp:** `db:migrate:deploy` (áp 6 migration mới, tổng 49 bản) → `SEED_DEMO_ACCOUNTS=true pnpm --filter @ud-nexus/db db:seed` (9 trường, 16 tên miền, 11 tài khoản mẫu) → `ALLOW_DEMO_SEED=true SEED_DEMO_ACCOUNTS=true pnpm --filter @ud-nexus/db db:seed:demo -- --reset --with-live-room`
- **Đối chiếu số lượng dữ liệu mẫu trong PostgreSQL:** `12` cuộc thi, `34` đội, `32` bài nộp, `67` phiếu chấm, `26` kết quả, `5` bài đăng Bảng tin, `22` khung giờ Phiên ghép đội `BKSHARK 2027` — **khớp 100% PR `#478`**.
- **Phạm vi diễn tập (trạng thái thực tế):**
  - `[x]` Đã hoàn tất 2 lượt diễn tập kỹ thuật tự động (duyệt 28/28 màn hình, chụp 5 ảnh minh chứng, quay video dự phòng).
  - `[ ]` **Chờ hoàn thành trong W5 trước 09/01/2027:** Buổi diễn tập trực tiếp đủ 5 thành viên (có lời dẫn, chuyển vai, bấm giờ đúng 15 phút và chuyển thử sang video dự phòng) để đóng hoàn toàn tiêu chí diễn tập của `T-140`.

### Kết quả 2 lượt diễn tập tự động bằng Playwright (`1280×720`, Chromium)

| Lượt | Thời lượng | Kết quả HTTP | Lỗi `5xx` | `pageerror` | Phát hiện & Xử lý |
|---|---:|---|---:|---:|---|
| **Lần 1** | `02:14` | `28/28` HTTP `200` | `0` | `0` | Phát hiện 2 lỗi chọn URL/trạng thái ở Cảnh 4 khi kiểm tra ảnh trực quan: (1) `/judge/assignments/01a2b0b7-e8f7-...` bị chặn trạng thái trong khi `giam-khao` còn 1 cuộc thi test E2E cũ chưa khai báo COI; (2) `/organizer/competitions/[id]/results` cần tham số `?roundId=...`, và `khoi-nghiep-xanh-2026` Vòng 3 báo thiếu ≥ 2 phiếu khóa/đội. |
| **Lần 2** (chính thức) | `01:58` *(tệp WebM: `01:59.87`)* | `28/28` HTTP `200` | `0` | `0` | Đổi sang bài chấm `01a2b0b7-eabf-7189-bfb9-e72e0d958d77` *(UUID của CSDL diễn tập 26/12)* hiện đầy đủ giao diện **60/40** (`7,7`, `Đã khóa`) và vòng `sang-tao-khoa-hoc-sinh-vien-2026` kèm `?roundId=01a2b0b7-e9c1-7366-bb15-46ee841f3b36` hiện đầy đủ bảng xếp hạng `Đã công bố` & nút `Xuất Excel`. Kiểm tra lại toàn bộ **5 ảnh minh chứng** bằng mắt — đạt 100%. |

### Kết quả kiểm tra Bộ Slide & Video dự phòng

- **Slide HTML (`demo/slide-demo-ud-nexus-2027-01-09.html`):** Đạt **12/12 slide không tràn ngang/tràn dọc** (`scrollWidth <= clientWidth`, `scrollHeight <= clientHeight`). Đã sửa chế độ lưới tổng quan (`G`) co giãn theo viewport, hỗ trợ bàn phím (`Tab`/`Enter`/`Space`), đặt lại `transform`/`zoom` khi in PDF, và xác nhận lại qua [`evidence/t-140-slides-preview.png`](evidence/t-140-slides-preview.png).
- **Slide PDF (`demo/slide-demo-ud-nexus-2027-01-09.pdf`):** 12 trang chuẩn 16:9 (`1280×720 px`), dung lượng **`1.721,7 KiB`** (`1.763.036 byte`, xuất thử trực tiếp từ chế độ lưới tổng quan vẫn đặt lại `transform`/`zoom` chuẩn).
- **Video dự phòng (`demo/video-du-phong-demo-ud-nexus.webm`):** Quay trực tiếp từ Lần 2 (`1280×720`, codec `vp9`, `01:59.87`, không âm thanh), nén từ bản gốc `21 MB` xuống **`3,39 MiB`** (`3.555.864 byte`, `237 kb/s`) bằng `ffmpeg-mac` (`15 fps`, `-crf 36`).

### Ghi nhận UX nhỏ để nhóm lưu ý trước 09/01/2027

- Ở độ phân giải `1280×720`, bảng xếp hạng trên `/organizer/competitions/[id]/results` cắt nhẹ cạnh phải cột *"Tóm tắt công khai"* khi thanh bên trái đang mở.
- Ở biểu ngữ COI của Giám khảo, tài khoản `giam-khao` trên CSDL dùng chung còn vướng 1 cuộc thi test E2E cũ (`Cuộc thi Luồng lõi E2E fe640695`) chưa khai báo xung đột lợi ích; cần chạy demo trên CSDL sạch (không có dữ liệu test E2E).
- Khi đang đăng nhập `btc` (`STAFF`), `/research/topics` chuyển hướng sang `/lecturer/topics` (`HTTP 200`).
