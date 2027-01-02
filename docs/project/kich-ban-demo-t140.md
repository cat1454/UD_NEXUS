# Kịch bản Demo 09/01/2027, Bộ Slide & Biên bản Diễn tập (T-140)

- **Task:** `T-140` · **Issue:** `#140` · **Milestone:** M4 · Ổn định & Demo
- **Phụ trách:** TV5 · Trần Hữu Đạt (`@tranhuudat1809-tech`)
- **Phụ thuộc:** `T-121` (`#121` — đã đóng, PR `#478`)
- **Bản đang mô tả:** `develop` commit `86a139b7`, chạy lại và cập nhật ngày 31/12/2026 (bản đầu: 26/12/2026 trên `ec0f8c0e`)

---

## 1. Tổng quan buổi Demo & Phân vai 5 thành viên

Buổi demo ngày **09/01/2027** giới thiệu phiên bản **UD_NEXUS v1.0** — Hệ sinh thái Đổi mới Sáng tạo & Nghiên cứu Liên trường Đại học Đà Nẵng — theo định dạng chuẩn **15 phút trình bày + 5 phút Q&A** (có biến thể rút gọn **10 phút** nếu Hội đồng điều chỉnh thời lượng).

| Khung giờ (chuẩn 15') | Khung giờ (rút gọn 10') | Nội dung | Người phụ trách chính | Hỗ trợ / Chuyển màn |
|---|---|---|---|---|
| `00:00 – 05:30` | `00:00 – 03:30` | Trình chiếu Slide 1–9: bối cảnh, kiến trúc 3 tiến trình, quy tắc `QT1–QT17`, chuyển sang demo | **TV5** (Đạt) | **TV1** (Phú) chốt điểm kiến trúc |
| `05:30 – 07:00` | `03:30 – 04:30` | **Cảnh 1 · Khách:** Trang chủ, cổng 12 cuộc thi, chi tiết `BKSHARK 2027`, kết quả Lớp 1 | **TV4** (Thư) | **TV5** điều hướng |
| `07:00 – 09:30` | `04:30 – 06:30` | **Cảnh 2 · Sinh viên (`sv-dut`):** Hồ sơ 4 trục, Phòng thảo luận nhắn hai chiều, Kênh 7 ngày, Bảng tin & Kênh 72h | **TV1** (Phú) | **TV4** (Thư) Bảng tin |
| `09:30 – 11:00` | `06:30 – 07:30` | **Cảnh 3 · Đội thi & Nộp bài:** Đội đang tuyển, Đội Bách Việt AI (`QT3`), nộp bài đa phiên bản (`QT7/QT8`) | **TV2** (Tuyền) | — |
| `11:00 – 13:15` | `07:30 – 08:45` | **Cảnh 4 · Giám khảo & BTC:** Khai báo COI (`QT9`), mở phiếu chấm 60/40 đã khóa, xem bảng xếp hạng đã công bố (`QT10`), chỉ nút Xuất Excel | **TV3** (Ngọc) | — |
| `13:15 – 15:00` | `08:45 – 10:00` | **Cảnh 5 · NCKH & Quản trị:** Đề tài gợi ý, thẩm định đơn vị (`QT2`), xử lý báo cáo vi phạm (`QT11`), nhật ký (`A04`), thống kê | **TV5** (Đạt) | **TV1** (Phú) chốt Slide 12 |
| `15:00 – 20:00` | `10:00 – 15:00` | **Q&A Hội đồng** (Slide 10–12 + ngân hàng 8 câu hỏi mục 6) | **Cả nhóm** | **TV1** điều phối kỹ thuật |

---

## 2. Bộ tài liệu đi kèm

| Hạng mục | Đường dẫn | Ghi chú sử dụng |
|---|---|---|
| **Slide HTML offline (12 slide, 16:9)** | [`demo/slide-demo-ud-nexus-2027-01-09.html`](demo/slide-demo-ud-nexus-2027-01-09.html) | Tự chứa ảnh và phông chữ, không cần mạng. Phím `←`/`→` chuyển slide, `G` xem lưới tổng quan, `S` bật/tắt ghi chú diễn giả |
| **Slide PDF dự phòng (12 trang, 16:9)** | [`demo/slide-demo-ud-nexus-2027-01-09.pdf`](demo/slide-demo-ud-nexus-2027-01-09.pdf) | Xuất trực tiếp từ bản HTML (`1280×720 px`), dùng khi máy chiếu không mở trình duyệt |
| **Video dự phòng quay thật (`1280×720`)** | [`demo/video-du-phong-demo-ud-nexus.webm`](demo/video-du-phong-demo-ud-nexus.webm) | Đủ 5 cảnh, 28 màn hình, dài `02:00`, không có tiếng. Phòng thảo luận có hai sinh viên nhắn qua lại thật. Mở sẵn trước giờ chiếu |
| **Ảnh xem trước bộ slide** | [`evidence/t-140-slides-preview.png`](evidence/t-140-slides-preview.png) | Lưới tổng quan 12 slide (chế độ `G`) |
| **Ảnh minh chứng Bảng tin (`sv-dut`)** | [`evidence/t-140-demo-student-drop-feed.png`](evidence/t-140-demo-student-drop-feed.png) | `/feed` của `sv-dut`, dữ liệu mẫu |
| **Ảnh minh chứng chấm điểm 60/40 (`giam-khao`)** | [`evidence/t-140-demo-judge-60-40.png`](evidence/t-140-demo-judge-60-40.png) | Phiếu chấm `Khởi nghiệp Xanh Sinh viên 2026 · Vòng 1` |
| **Ảnh minh chứng kết quả BTC (`btc`)** | [`evidence/t-140-demo-organizer-results.png`](evidence/t-140-demo-organizer-results.png) | Bảng xếp hạng đã công bố `Giải thưởng Sáng tạo Khoa học Sinh viên 2026 · Vòng chung khảo` |
| **Ảnh minh chứng Thống kê Quản trị (`admin`)** | [`evidence/t-140-demo-research-admin.png`](evidence/t-140-demo-research-admin.png) | `/admin/stats`, thống kê toàn ĐHĐN và nút Xuất Excel, dữ liệu mẫu |

---

## 3. Checklist chuẩn bị trước giờ G (`T-60` → `T-0`)

### `T-60` · Khởi động hạ tầng & Dựng dữ liệu nền

Demo chạy ở **máy cá nhân**, vì đăng nhập nhanh bằng tài khoản mẫu (`dev-login`) chỉ có khi địa chỉ web là `localhost`. Staging tắt hẳn chức năng này.

Nên dùng bản build production bằng Docker Compose. `pnpm dev` hiện nhãn gỡ lỗi của Next.js ở góc màn hình và phải biên dịch khi mở trang lần đầu.

Dùng CSDL sạch. CSDL đã chạy test E2E sẽ lẫn các cuộc thi `Cuộc thi Luồng lõi E2E...` và làm hiện biểu ngữ nhắc khai báo xung đột ở Cảnh 4.

```bash
# 1. Hạ tầng
docker compose up -d postgres redis minio minio-init mailpit

# 2. Migration và dữ liệu nền (9 trường, 16 tên miền, 11 tài khoản mẫu)
pnpm --filter @ud-nexus/db db:migrate:deploy
SEED_DEMO_ACCOUNTS=true pnpm --filter @ud-nexus/db db:seed

# 3. Dữ liệu demo. Chưa thêm --with-live-room ở bước này
ALLOW_DEMO_SEED=true SEED_DEMO_ACCOUNTS=true pnpm --filter @ud-nexus/db db:seed:demo -- --reset

# 4. Web, Realtime, Worker bản production
docker compose up -d --build
```

Các lệnh trên viết cho Bash. PowerShell đặt biến bằng `$env:ALLOW_DEMO_SEED='true'` trước khi chạy.

**Về Staging:** chỉ dùng cho Cảnh 1 (khách). Muốn demo các vai còn lại phải đăng nhập Google thật và chạy workflow `seed-staging-demo.yml` với `primary_email`, `partner_email`. Workflow này ghi dữ liệu mẫu vào Staging nên hỏi TV1 trước khi chạy.

### `T-30` · Kiểm tra sức khỏe và thêm nội dung cho các màn đang trống

```bash
curl -fsS http://localhost:3000/api/v1/health/ready
curl -fsS http://localhost:4001/health/ready
curl -fsS http://localhost:4002/health/ready
```

Cả ba phải trả `HTTP 200`. Sau đó làm ba việc trên giao diện. Bộ seed không tạo sẵn các nội dung này, nên bỏ qua thì Cảnh 3 và Cảnh 5 chỉ có màn trống.

| # | Tài khoản | Thao tác | Dùng ở |
|---|---|---|---|
| 1 | `sv-dut` | Vào **Đội Bách Việt AI** → **Đăng tin tuyển** → mảng **Mô hình kinh doanh**, 1 người → **Đăng tin** | Cảnh 3, `/teams/recruiting` |
| 2 | `btc` | Vào `/lecturer/topics` → **Đăng đề tài** → nhập tên và mô tả → **Đăng** | Cảnh 5, đề tài gợi ý |
| 3 | `sv-vku` | Vào `/feed` → nút **⋯** ở bài của **Nắng Mới** → **Báo cáo bài đăng** → **Tin rác hoặc lặp nội dung** → **Gửi báo cáo** | Cảnh 5, `/admin/moderation` |

Nếu phải chạy lại seed với `--reset`: làm lại việc 1. Việc 2 và 3 vẫn còn, không làm lại (đăng lần nữa sẽ có hai đề tài trùng tên, còn báo cáo lần nữa bị từ chối).

### `T-15` · Tài khoản và lưu ý

Đăng nhập sẵn mỗi vai ở một cửa sổ riêng (hồ sơ trình duyệt khác nhau hoặc ẩn danh) để khỏi đăng xuất giữa chừng.

| Tài khoản (`dev-login`) | Vai trò | Dùng cho cảnh | Lưu ý |
|---|---|---|---|
| `sv-dut` | Sinh viên Bách khoa | 2, 3, 5 | Có sẵn `Đội Bách Việt AI`, bài nháp v2, kênh 7 ngày và kênh 72 giờ |
| `sv-vku` | Sinh viên Việt - Hàn | 2 | Người thứ hai trong phòng thảo luận |
| `giam-khao` | Giám khảo Mẫu | 4 | Đã khai báo xung đột ở cả 6 cuộc thi mẫu |
| `btc` | Cán bộ BTC Mẫu | 4, 5 | Cũng là giảng viên đăng đề tài gợi ý |
| `admin` | Quản trị viên Mẫu | 5 | |

**Mã mời đội thi:** `BK27SH` (`BKSHARK Pioneer`, đang tuyển), `DN26A8` (`Đội B`, đang tuyển), `BK269H` (`Đội Bách Việt AI`, đủ điều kiện).

**Đường dẫn ở Cảnh 4** đổi theo từng lần seed nên mở từ giao diện, không chép UUID:

- **Giám khảo:** `/judge/assignments` → lọc `Khởi nghiệp Xanh Sinh viên 2026` → **Xem** một bài ở `Vòng 1: Sơ loại ý tưởng`.
- **BTC:** `/organizer` → chọn `Giải thưởng Sáng tạo Khoa học Sinh viên 2026` → **Kết quả** → **Mở kết quả** ở `Vòng chung khảo` → cuộn xuống **Bảng xếp hạng**.

### `T-02` · Mở phòng thử (bắt buộc, làm sau cùng)

```bash
ALLOW_DEMO_SEED=true SEED_DEMO_ACCOUNTS=true pnpm --filter @ud-nexus/db db:seed:demo -- --with-live-room
```

- Phòng mở 15 phút kể từ lúc chạy lệnh, đủ cho Cảnh 2 ở `07:00 – 09:30`. Phiên thật chỉ 8 phút, nói rõ điều này khi demo.
- **Không vào thử phòng trước Cảnh 2.** Ai đã vào rồi rời quá 60 giây thì không vào lại được, trang báo *"Không tải được phòng thảo luận"*.
- **Lỡ vào thử rồi** thì chạy lại lệnh trên cũng không cứu được. Phải chạy `db:seed:demo -- --reset --with-live-room`, rồi làm lại việc 1 ở `T-30`.
- Khi đã vào phòng ở Cảnh 2, giữ nguyên tab của cả hai sinh viên cho đến khi nói xong.

### `T-05` · Mở sẵn các cửa sổ trình chiếu

1. Tab 1: [`slide-demo-ud-nexus-2027-01-09.html`](demo/slide-demo-ud-nexus-2027-01-09.html) (chế độ toàn màn hình `F11`, kiểm tra phím `→`).
2. Năm cửa sổ `http://localhost:3000/`: khách, `sv-dut`, `sv-vku`, `giam-khao` và `btc`, `admin`.
3. Cửa sổ/Tab dự phòng: [`video-du-phong-demo-ud-nexus.webm`](demo/video-du-phong-demo-ud-nexus.webm) đã tải sẵn ở đầu video, tắt thông báo máy tính (Do Not Disturb).
4. Cỡ chữ trình duyệt `100%` ở `1280×720`, `125–150%` ở `1920×1080` để người ngồi xa đọc được.

---

## 4. Kịch bản chi tiết từng cảnh (`00:00` → `15:00`)

### Phần A · Trình bày Slide (`00:00` → `05:30`)

| Thời gian | Slide | Điểm nhấn chính cần nói |
|---|---|---|
| `00:00 – 00:45` | **Slide 1** (Trang bìa) | Giới thiệu UD_NEXUS, 9 trường, 6 tuần (`03/12/2026 → 09/01/2027`). |
| `00:45 – 01:45` | **Slide 2** (Bài toán) | Bốn việc đang rời rạc và cách hệ thống xử lý. Đơn vị tổ chức tự chủ, v1.0 không dùng AI. |
| `01:45 – 02:30` | **Slide 3** (Quy mô) | 65 chức năng, 17 quy tắc, 231 API, 68 bảng. Đếm từ `docs/design/data/*.json` ngày 31/12/2026, có 54 migration. |
| `02:30 – 03:15` | **Slide 4** (Kiến trúc) | Vì sao tách Web, Realtime, Worker và đặt quy tắc ở `packages/core`. |
| `03:15 – 03:50` | **Slide 5** (Tài khoản đến bài nộp) | `QT1` → `QT3` → `QT7/QT8`: xác minh, mã mời, nhiều phiên bản, kiểm tệp và liên kết. |
| `03:50 – 04:30` | **Slide 6** (Phiên ghép đội) | 2 phút xác nhận, 30 giây ghép phòng, 8 phút thảo luận, 90 giây chọn. Kết quả lấy theo bên chọn dè dặt hơn (`QT5`). |
| `04:30 – 05:00` | **Slide 7** (Bảng tin & Kiểm duyệt) | Kênh 72 giờ, không báo từ chối, xem danh tính phải ghi lý do (`QT11`). |
| `05:00 – 05:30` | **Slide 8–9** (Chấm thi, NCKH, bản đồ demo) | Khai báo xung đột (`QT9`), công bố hai lớp (`QT10`), nghiên cứu nối với cuộc thi (`R01–R10`), rồi chuyển sang màn hình thật. |

### Phần B · Demo trực tiếp 5 cảnh (`05:30` → `15:00`)

| Cảnh & Giờ | Đường dẫn thật (đã kiểm chứng) | Thao tác trực tiếp & Lời dẫn | Quy tắc / Chức năng |
|---|---|---|---|
| **Cảnh 1 · Khách**<br />`05:30 – 07:00` | 1. `/`<br />2. `/competitions`<br />3. `/competitions/demo-bkshark-2027`<br />4. `/competitions/demo-udn-digital-impact-2026/results` | Cuộn trang chủ khách, mở cổng cuộc thi: 8 cuộc thi ở mục **Đang diễn ra**, phần còn lại ở **Đã tổ chức** (tổng 12). Mở chi tiết **BKSHARK 2027** để xem thể lệ & lịch thi. Mở kết quả công khai `UDN Digital Impact 2026` chỉ ra **Lớp 1 công khai chỉ hiện giải thưởng/thứ hạng, không lộ điểm chi tiết**. | `G01`, `G02`, `QT10` (Lớp 1) |
| **Cảnh 2 · Sinh viên (`sv-dut`)**<br />`07:00 – 09:30` | 1. `/home`<br />2. `/me`<br />3. `/drop`<br />4. `/drop/rooms/019b1000-0000-7000-8000-000000000912`<br />5. `/saved-connections/019b1000-0000-7000-8000-000000000931`<br />6. `/feed`<br />7. `/connections/019b1000-0000-7000-8000-000000000822` | Chuyển sang cửa sổ `sv-dut`. Mở `/me` giới thiệu **Hồ sơ năng lực tự tổng hợp & biểu đồ 4 trục tư duy**. Mở `/drop` cho xem lịch phiên. Vào phòng thử ở cả hai cửa sổ `sv-dut` và `sv-vku`, **mỗi bên nhắn một câu** để thấy tin đến ngay và chỉ có bí danh. Sau đó mở kênh 7 ngày. Sang `/feed` (5 bài đăng, bình luận đa nhãn) và mở kênh `OPEN` 72h minh họa cơ chế **cả hai cùng chọn mới mở danh tính**. | `U03`, `QT4`, `QT5`, `QT6`, `N01–N06` |
| **Cảnh 3 · Đội thi & Nộp bài**<br />`09:30 – 11:00` | 1. `/teams`<br />2. `/teams/recruiting`<br />3. `/teams/019b1000-0000-7000-8000-000000000501`<br />4. `/teams/019b1000-0000-7000-8000-000000000501/submissions/019b1000-0000-7000-8000-000000000301` | Xem danh sách đội của `sv-dut` và trang đội đang tuyển (có tin đã đăng ở `T-30`). Mở **Đội Bách Việt AI** (`ELIGIBLE`), nêu mã mời Crockford Base32 (`BK269H`). Mở màn hình soạn hồ sơ (nháp v2), chỉ ra lịch sử phiên bản, khóa trường tránh ghi đè, kiểm tra liên kết whitelist chống SSRF và kiểm cấu trúc PDF. | `QT3`, `QT7`, `QT8`, `U05–U08` |
| **Cảnh 4 · Giám khảo & BTC**<br />`11:00 – 13:15` | 1. `/judge/assignments`<br />2. `/judge/conflicts`<br />3. *(Chọn bài Vòng 1 Khởi nghiệp Xanh)*<br />4. `/organizer`<br />5. *(Kết quả Vòng chung khảo, Sáng tạo KHSV 2026)*<br />6. `/organizer/stats` | Đăng nhập `giam-khao`, mở danh sách bài phân công (`SC-32`) và trang khai báo xung đột lợi ích (`QT9`). Mở phiếu chấm **60/40** đã khóa của `Khởi nghiệp Xanh Sinh viên 2026 · Vòng 1` (trái đọc đề tài, phải thang 1–10). Chuyển sang `btc`, mở cổng BTC, xem **bảng xếp hạng đã công bố** `Giải thưởng Sáng tạo Khoa học Sinh viên 2026 · Vòng chung khảo` (chỉ ra điểm TB, giải thưởng, nút **Xuất Excel**), sau đó lướt `/organizer/stats`. | `J01–J03`, `QT9`, `QT10`, `B01–B10`, `N11` |
| **Cảnh 5 · NCKH & Quản trị**<br />`13:15 – 15:00` | 1. `/lecturer/topics` (`btc`)<br />2. `/research/topics` (`sv-dut`)<br />3. `/admin` (`admin`)<br />4. `/admin/units`<br />5. `/admin/moderation`<br />6. `/admin/audit-logs`<br />7. `/admin/stats` | Giảng viên (`btc`) có đề tài đang nhận đơn, sinh viên (`sv-dut`) thấy đề tài đó và nút **Ứng tuyển**. Sang `admin`: ở **Thẩm định** bấm **Đã duyệt** để thấy 6 đơn vị. Ở **Kiểm duyệt** bấm **Xem chi tiết** → **Xem danh tính thật**, nhập lý do, rồi mở **Nhật ký hệ thống** cho Hội đồng thấy đúng lần xem vừa rồi đã được ghi. Kết ở `/admin/stats`, quay về Slide 10–12. Dữ liệu mẫu chưa có đề tài đang thực hiện, nên phần thuyết minh, nghiệm thu và Lab-to-Market chỉ trình bày ở Slide 8. | `R01–R10`, `QT2`, `QT11`, `A01–A04` |

---

## 5. Phương án dự phòng sự cố & Mốc thời gian Video dự phòng

**Quy tắc chuyển sang dự phòng (< 30 giây):**
- Nếu mạng phòng họp mất, container lỗi, hoặc một màn hình quay vòng tải quá **30 giây**, **không gỡ lỗi trực tiếp trước Hội đồng** — nói gọn: *"Để đảm bảo thời lượng, nhóm xin phát tiếp đoạn đã ghi hình trên cùng phiên bản."* và mở [`demo/video-du-phong-demo-ud-nexus.webm`](demo/video-du-phong-demo-ud-nexus.webm) đúng mốc thời gian bên dưới.
- Nếu trình duyệt lỗi khi mở slide HTML, chuyển ngay sang [`demo/slide-demo-ud-nexus-2027-01-09.pdf`](demo/slide-demo-ud-nexus-2027-01-09.pdf).
- Không chuyển sang Staging giữa chừng: ở đó không đăng nhập được bằng tài khoản mẫu.
- Cảnh nào hỏng thì phát đoạn video của cảnh đó, rồi quay lại demo trực tiếp ở cảnh sau.

**Mốc thời gian trong `demo/video-du-phong-demo-ud-nexus.webm`** (28 màn hình, quay ngày 31/12/2026 trên `86a139b7`, tên cảnh hiện sẵn ở cuối khung hình):

| Mốc thời gian | Cảnh | Nội dung ghi hình |
|---|---|---|
| `00:00 – 00:04` | Cảnh 1 | Trang chủ khách |
| `00:04 – 00:08` | Cảnh 1 | Cổng cuộc thi |
| `00:08 – 00:13` | Cảnh 1 | Chi tiết BKSHARK 2027 |
| `00:13 – 00:16` | Cảnh 1 | Kết quả công khai, không lộ điểm |
| `00:16 – 00:19` | Cảnh 2 | Trang chủ sinh viên |
| `00:19 – 00:23` | Cảnh 2 | Hồ sơ năng lực 4 trục tư duy |
| `00:23 – 00:27` | Cảnh 2 | Lịch Phiên ghép đội |
| `00:27 – 00:34` | Cảnh 2 | Phòng thảo luận ẩn danh 8 phút |
| `00:34 – 00:37` | Cảnh 2 | Kênh trao đổi 7 ngày sau phiên |
| `00:37 – 00:42` | Cảnh 2 | Bảng tin ý tưởng ẩn danh |
| `00:42 – 00:46` | Cảnh 2 | Kênh 72 giờ, hai bên cùng đồng ý mới mở danh tính |
| `00:46 – 00:49` | Cảnh 3 | Đội của tôi |
| `00:49 – 00:53` | Cảnh 3 | Đội đang tuyển thành viên |
| `00:53 – 00:57` | Cảnh 3 | Không gian Đội Bách Việt AI |
| `00:57 – 01:02` | Cảnh 3 | Soạn hồ sơ, lịch sử phiên bản |
| `01:02 – 01:06` | Cảnh 4 | Bài được phân công |
| `01:06 – 01:09` | Cảnh 4 | Khai báo xung đột lợi ích |
| `01:09 – 01:14` | Cảnh 4 | Phiếu chấm bố cục 60/40 |
| `01:14 – 01:17` | Cảnh 4 | Cổng Ban tổ chức |
| `01:17 – 01:23` | Cảnh 4 | Bảng kết quả đã công bố |
| `01:23 – 01:26` | Cảnh 4 | Thống kê đơn vị |
| `01:26 – 01:32` | Cảnh 5 | Giảng viên đăng đề tài gợi ý |
| `01:32 – 01:35` | Cảnh 5 | Sinh viên xem và ứng tuyển đề tài |
| `01:35 – 01:38` | Cảnh 5 | Cổng quản trị |
| `01:38 – 01:43` | Cảnh 5 | Thẩm định đơn vị tổ chức |
| `01:43 – 01:50` | Cảnh 5 | Kiểm duyệt báo cáo vi phạm |
| `01:50 – 01:55` | Cảnh 5 | Nhật ký ghi lại lần xem danh tính |
| `01:55 – 02:00` | Cảnh 5 | Thống kê toàn hệ thống |

---

## 6. Ngân hàng 8 câu hỏi Q&A Hội đồng

1. **Tại sao v1.0 không dùng AI/LLM cho Phiên ghép đội và lọc nhận định?**
   Chốt từ Milestone 1 (`docs/design/01-phan-tich-yeu-cau.md`, mục 1.2): lọc xác định (≥ 40 ký tự, chống trùng lặp, không chép đề, không số điện thoại/liên kết) đảm bảo **minh bạch, kiểm thử được, 0 chi phí API bên ngoài và không lộ dữ liệu sinh viên sang bên thứ ba**. Kiến trúc Worker tách rời cho phép bổ sung sau v1.0 nếu ĐHĐN có nhu cầu.

2. **Làm sao bảo vệ danh tính người dùng trước khi hai bên đồng ý (`QT5`)?**
   Dữ liệu phòng thảo luận (cả REST và Socket.IO) dựng từ danh sách trường cho phép (`buildDropRoomDetail`/`buildDropRoomState` trong `packages/core/src/drop/room-view.ts`), truy vấn phòng không đọc `user_id`, họ tên, email hay trường. Kết quả phòng là lựa chọn thấp hơn giữa hai bên (**Lập đội** > **Giữ kết nối** > **Kết thúc**). Xem báo cáo rà soát bảo mật `T-112` (trong phạm vi kiểm thử đã thực hiện).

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
   Chốt rõ trong phạm vi loại trừ v1.0: chưa nối API đào tạo từng trường, chưa đồng bộ điểm rèn luyện, chưa có Microsoft 365 theo tenant (v1.0 dùng Google OIDC + OTP email trường), và Zalo OA/ZNS là tùy chọn. Chứng nhận thành tích (`T-118`) đã có trên `develop`. Quy tắc `QT12` còn thiếu bước dọn bằng chứng kiểm duyệt sau 180 ngày. Về bảo mật (`T-112` §9–§11): các mục **`M-1`, `M-2`, `M-3`, `M-5` đã sửa**; `M-4` (fail-open khi Redis lỗi) và `L-1` được chấp nhận có điều kiện theo `ADR-28`, `L-2` và `L-3` được chấp nhận theo lý do riêng ghi ở `T-112` §9; `pnpm audit` sạch sau vá override `T-091` (23/12). Cấu hình Compose production (`docker-compose.production.yml`) đã có test config nhưng chưa triển khai chạy trên VM ĐHĐN.

---

## 7. Biên bản diễn tập

- `[x]` Diễn tập kỹ thuật tự động đủ 5 cảnh, 28 màn hình.
- `[ ]` **Còn phải làm trước 09/01/2027:** cả 5 thành viên diễn tập trực tiếp, có lời dẫn, bấm giờ 15 phút và chuyển thử sang video. Tiêu chí *"Đã diễn tập kịch bản trọn vẹn ít nhất 1 lần"* của T-140 chỉ đạt sau buổi này.

| Lần | Bản mã | Cách chạy | Kết quả |
|---|---|---|---|
| 26/12/2026 (2 lượt) | `ec0f8c0e` | `pnpm dev`, CSDL có lẫn dữ liệu E2E | 28/28 trang trả `HTTP 200`, nhưng xem lại video thì phòng thảo luận hiện *"Không tải được phòng thảo luận"* và một số màn trống hoặc chưa tải xong |
| 31/12/2026 | `86a139b7` | Bản build production, CSDL tạo mới, đủ các bước `T-60`, `T-30`, `T-02` | 28 màn hình đều có nội dung, không có phản hồi lỗi, không có lỗi JavaScript. Hai sinh viên nhắn qua lại được trong phòng |

Lần 31/12 chạy trực tiếp ba ứng dụng đã build, chưa chạy qua `docker compose up --build`. Người phụ trách máy trình chiếu cần chạy thử lệnh đó trên đúng máy sẽ dùng.

**Slide:** 12 trang, không tràn khung ở `1280×720`, chữ nhỏ nhất 16 px, không gọi ra mạng. Đã thử phím mũi tên, `G`, `Tab`, `Enter`, `S` và xuất PDF.
