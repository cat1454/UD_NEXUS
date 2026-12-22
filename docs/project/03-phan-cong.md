# 03 · Phân công công việc

## Nguyên tắc chia việc (tỷ trọng 40% / 20% / 20% / 10% / 10%, cả 5 người đều làm Full-stack BE + FE)

- **Lát dọc full-stack cho mọi thành viên:** cả 5 người đều trực tiếp làm **cả Backend (Prisma + Zod + API) lẫn Frontend (Next.js + Tailwind)** cho đúng mảng của mình, giúp 2 thành viên 10% học được trọn luồng thực tế thay vì chỉ cắt giao diện.
- **Phân tầng độ khó & khối lượng theo tỷ trọng:**
  - **TV1 (Tech Lead — 40%):** nắm trọn hạ tầng, bảo mật, xác thực, Redis/BullMQ và **lõi Realtime (Phiên ghép đội & Bảng tin BE + FE)**.
  - **TV2 & TV3 (2 Core Dev — 20% mỗi người):** nắm 2 lát dọc nghiệp vụ lớn (Đội thi/Bài nộp/Tệp và BTC/Chấm điểm/Kiểm duyệt/Báo cáo) gồm cả BE và FE.
  - **TV4 & TV5 (2 thành viên hỗ trợ — 10% mỗi người):** đảm nhận các lát dọc **CRUD + UI rõ ràng, độc lập, không nằm trên đường găng rủi ro cao** (Cổng cuộc thi, Hồ sơ năng lực, Đặt lịch cố vấn, Tên miền & Xác minh sinh viên, Cố vấn BTC, Thống kê UI và QA/E2E) — vừa học đủ BE + FE vừa an toàn tiến độ.
- **Mỗi mảng có một người chịu trách nhiệm chính** (cột A trong RACI) để luôn có người quyết.
- **Sức chứa tính theo tỷ trọng `roles[].share` trong [`plan.json`](plan.json):** tổng sức chứa nhóm 6 tuần là **735 giờ** (TV1: 294 giờ · TV2, TV3: 147 giờ/người · TV4, TV5: 73,5 giờ/người). Kế hoạch hiện giao **641,0 giờ** (đã gồm 54 giờ NCKH & Lab-to-Market: `TV1: 277,5h [43,3%]`, `TV2: 114,0h [17,8%]`, `TV3: 122,5h [19,1%]`, `TV4: 59,0h [9,2%]`, `TV5: 68,0h [10,6%]`); phần dư dành cho review PR, mentoring, sửa lỗi và phát sinh.
- **AI hỗ trợ, người chịu trách nhiệm:** được dùng AI để sinh code và test, nhưng người phụ trách phải đọc hiểu từng dòng trước khi mở PR, và người review là người thật.

## 5 vai trò

Mã TV1–TV5 khớp cột "Phụ trách" ở Tab 4 của [sheet thiết kế](../design/README.md).

| Mã | Thành viên (GitHub) | Tỷ trọng | Vai trò | Sở hữu (Backend + Frontend) | Chức năng chính trong đặc tả |
|---|---|---:|---|---|---|
| **TV1** | **Huỳnh Phước Phú** (`@cat1454`) | **40%** | Tech Lead – Nền tảng · Realtime & DevOps | Monorepo, Docker Compose, CI/CD, Design system (`tokens.css` → Tailwind, T-037), khung ứng dụng layout/nav (T-039), schema chấm điểm & kết quả (T-023), Google OIDC & phiên, RBAC guard, dữ liệu cá nhân, thông báo/Outbox/Web Push/PWA, khóa trường Redis, công bố nguyên tử/hẹn giờ, bảng kết quả công khai Lớp 1 và trang kết quả của đội (BE+UI), logging, **toàn bộ lõi Realtime (Socket.IO, BullMQ, Phiên ghép đội BE+FE, Bảng tin BE & kênh trao đổi UI)**, thiết lập Staging Ubuntu (Cloudflare Tunnel + Tailscale), tiếp nhận & triển khai Production ĐHĐN, kiểm thử tải & OWASP, hợp đồng/phân quyền NCKH, lưu báo cáo/nghiệm thu & chuyển tiếp Đề tài → Dự án thi (`R06–R07`, `R09`), giao diện nộp và xét duyệt NCKH, nối thao tác Lab-to-Market hai chiều (`SC-42–SC-47`) | G05, U01, U04, U12, B03, B04, B09, G03 (BE+UI), U10 (UI), N01–N07 (Realtime/BE+UI), N12–N15, R06–R07 (lưu trữ), R01–R08 (UI), R09–R10 (ràng buộc, UI) |
| **TV2** | **Nguyễn Thị Cẩm Tuyền** (`@lacachua`) | **20%** | Core Dev – Đội thi · Bài nộp & Tệp (BE+FE) | Schema cuộc thi/đội/bài nộp, fixture test, đội thi & mã mời Crockford Base32 (`QT3`), soạn đa phiên bản + UI soạn/nộp bài, kiểm tra liên kết SSRF & sửa 24h, tải tệp MinIO/S3 & ClamAV, kết quả Lớp 2, lập đội từ phòng/Bảng tin, E2E & diễn tập phiên thử, BE lập/sửa thuyết minh NCKH, gửi/xác nhận hướng dẫn GVHD và nộp tổng kết/nghiệm thu (`R01`, `R03`, `R04`, `R06`, `R07`) | U05–U08, U10, N04 (đội), N07 (lập đội), N08, N09, R01, R03, R04, R06, R07 |
| **TV3** | **Huỳnh Mỹ Ngọc** (`@hmngoc476`) | **20%** | Core Dev – BTC · Chấm điểm & Kiểm duyệt (BE+FE) | đơn vị tổ chức, cuộc thi & vòng thi (BE+UI), máy trạng thái, Giám khảo & COI, chấm/khóa điểm + bố cục 60/40, nhật ký kiểm toán bất biến, báo cáo vi phạm & hàng đợi kiểm duyệt (BE+UI), thống kê BE, xuất Excel, chứng nhận, thiết lập Playwright + axe trong CI (T-043), ma trận `QT1–QT17`, migration NCKH, duyệt tại đơn vị chủ trì, tra cứu theo quyền, chuyển tiếp Dự án thi → Đề tài & kiểm thử Lab-to-Market (`R05`, `R08`, `R10`) | B01, B02, B05, B07, B08, B10, B11, J01–J03, A01, A03, A04, U11 (API), N10, N11 (BE), N16, R05, R08, R10 |
| **TV4** | **Nguyễn Thị Thư** (`@ntthuw`) | **10%** | Full-stack – Cổng cuộc thi · Hồ sơ & Cố vấn SV | **BE + FE:** Cổng cuộc thi & chi tiết cuộc thi (`G01`, `G02`), Hồ sơ năng lực (`U03`), Đặt lịch cố vấn & xem góp ý (`U09`), Trung tâm thông báo UI, UI báo cáo/khiếu nại, UI đăng ký đội vào phiên, UI Bảng tin & E2E Bảng tin, tuyển cộng sự NCKH (BE `R02`), hàm `checkTeamEligibility` (`QT3`, T-033), README | G01, G02, G04 (UI), U03, U09, U11 (UI), U12 (UI), N05 (UI), R02 (BE) |
| **TV5** | **Trần Hữu Đạt** (`@tranhuudat1809-tech`) | **10%** | Full-stack & QA – Xác minh · Cố vấn BTC & Nghiệm thu | **BE + FE:** Khai báo trường & MSSV (`U02`), Quản trị tên miền email (`A02`), API & UI BTC xác minh sinh viên (`B12`), Cấu hình & khung giờ/biên bản Cố vấn (`B06`, `J04`, `J05`), Component dùng chung, Trang đăng nhập & chấp thuận UI, UI Cổng BTC tạo cuộc thi, UI thống kê; **QA:** E2E luồng lõi, kiểm thử nghiệm thu đề tài NCKH (`R01–R08`), WCAG 2.2, kiểm thử chấp nhận & kịch bản bàn giao | U02, A02, B12, B06, J04, J05, G05 (UI), B01/B10 (UI), N11 (UI), R01–R08 (QA) · WCAG |

Họ tên (`roles[].member`) và tài khoản GitHub (`roles[].github`) của cả 5 thành viên đã được khai báo trong [`plan.json`](plan.json); khi đồng bộ, issue tự giao cho đúng người.

## Ma trận RACI cho các hoạt động chung

R = làm · A = chịu trách nhiệm cuối · C = được hỏi ý kiến · I = được báo

| Hoạt động | TV1 (40%) | TV2 (20%) | TV3 (20%) | TV4 (10%) | TV5 (10%) |
|---|:-:|:-:|:-:|:-:|:-:|
| Lập kế hoạch tuần, cập nhật `plan.json` | **A/R** | C | C | I | I |
| Sheet thiết kế (`docs/design/data/*.json`) | **A** | R (Tab 2) | R (Tab 1, 3) | R (Tab 5) | R (Tab 5, tên miền) |
| Kiến trúc, ADR trong [06 · Tradeoff](06-tradeoff.md) | **A/R** | C | C | I | I |
| Schema Prisma và migration | **A/R** | R | R | C | C |
| Hợp đồng API & tính năng BE+FE theo mảng | **A/R** (Nền tảng/Realtime) | **A/R** (Đội/Bài nộp) | **A/R** (BTC/Chấm/Admin) | R (Cổng/Hồ sơ/Cố vấn SV) | R (Xác minh/Cố vấn BTC) |
| Design system & component dùng chung | **A/R** (Tokens/Tailwind/Layout/Nav) | C | C | R (Review UI) | R (Component chung) |
| Đề tài NCKH & chuyển tiếp Lab-to-Market (`R01–R10`) | **A/R** (Hợp đồng/Lưu trữ/R09/UI NCKH) | R (Thuyết minh/GVHD/Tổng kết) | R (Migration/Đơn vị/Tra cứu/R10) | R (Tuyển cộng sự) | R (QA nghiệm thu NCKH) |
| Test `QT1–QT17` | R | R | **A/R** | R (E2E Bảng tin) | R (E2E lõi/NCKH/WCAG) |
| CI/CD, Staging Ubuntu, Production ĐHĐN, phát hành | **A/R** | I | I | I | I |
| Kiểm thử tải Phiên ghép đội (1.000 WebSocket) | **A/R** | C | I | I | I |
| Kiểm thử chấp nhận và kịch bản bàn giao | C | R | R | R | **A/R** |

## Cặp review chéo và quy tắc approve (chỉ Phú, Tuyền, Ngọc được quyền review)

- **Chỉ 3 thành viên nòng cốt có thẩm quyền review & approve PR:** **Huỳnh Phước Phú (`TV1 · @cat1454`)**, **Nguyễn Thị Cẩm Tuyền (`TV2 · @lacachua`)** và **Huỳnh Mỹ Ngọc (`TV3 · @hmngoc476`)** (khai báo trong `.github/CODEOWNERS` và kiểm tra tự động bằng `.github/workflows/pr-gate.yml`). `TV4` (`@ntthuw`) và `TV5` (`@tranhuudat1809-tech`) không nằm trong nhóm reviewer hợp lệ.
- **Tuyền và Ngọc review mọi PR:** workflow `pr-gate` tự gắn cả `Tuyền` và `Ngọc` (trừ chính tác giả). Góp ý và yêu cầu sửa của họ hiển thị trên PR để tác giả xử lý.
- **Trưởng nhóm (`TV1 · Phú`) giữ quyền chốt merge:** PR của `TV2–TV5` merge khi Phú approve trên commit mới nhất. Approve của Phú ghi đè yêu cầu sửa của Tuyền hoặc Ngọc; yêu cầu sửa của Phú luôn chặn merge.
- **PR của Trưởng nhóm:** chỉ cần CI đạt, Tuyền và Ngọc được gắn review nhưng không chặn merge. Code do AI sinh vẫn phải được người phụ trách đọc hiểu trước khi merge.

| Người mở PR | Tự động gắn Request Review | Điều kiện merge |
|---|---|---|
| **TV1 · Phú** (`@cat1454`) | `@lacachua`, `@hmngoc476` | CI đạt |
| **TV2 · Tuyền** (`@lacachua`) | `@hmngoc476`, `@cat1454` | **Phú (`@cat1454`) approve** |
| **TV3 · Ngọc** (`@hmngoc476`) | `@lacachua`, `@cat1454` | **Phú (`@cat1454`) approve** |
| **TV4 · Thư** (`@ntthuw`) | `@lacachua`, `@hmngoc476`, `@cat1454` | **Phú (`@cat1454`) approve** |
| **TV5 · Đạt** (`@tranhuudat1809-tech`) | `@lacachua`, `@hmngoc476`, `@cat1454` | **Phú (`@cat1454`) approve** |

Mục tiêu: PR được review trong vòng 12 giờ; PR trên đường găng được review trong ngày.

## Khi có người vắng hoặc quá tải

- Bảng tải công việc theo người và tuần (kèm hạn mức từng người theo tỷ trọng) nằm trong [02 · Danh sách task](02-tasks.md). Ô có dấu ⚠ là đang quá sức chứa.
- TV2 bọc lót cho TV4, TV3 bọc lót cho TV5; TV1, TV2, TV3 bọc lót chéo ở phần lõi khi một người vắng quá 1 ngày.
- Chuyển task: đổi `owner` trong `plan.json`, đổi người được giao trên issue, ghi lý do trong issue.
