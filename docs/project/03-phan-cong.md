# 03 · Phân công công việc

## Nguyên tắc chia việc

- **Chia theo lát dọc (vertical slice):** mỗi người sở hữu trọn một mảng nghiệp vụ, từ schema, API tới giao diện của mảng đó, nên ít phải chờ nhau.
- **TV5 giữ chất lượng giao diện chung:** design system, component dùng chung, các màn hình nặng giao diện, kiểm thử tiếp cận và kiểm thử chấp nhận.
- **Mỗi mảng có một người chịu trách nhiệm chính** (cột A trong RACI) để luôn có người quyết.
- **Sức chứa mặc định mỗi người:** 12 giờ ở tuần 0, 30 giờ mỗi tuần ở tuần 1–3, 25 giờ ở tuần 4 (nghỉ 1/1), 20 giờ ở tuần 5. Kế hoạch hiện tại giao khoảng 92–99 giờ mỗi người trên khoảng 147 giờ sức chứa. Phần còn lại dành cho review PR, sửa lỗi và họp. Sức chứa đặt trong `sprints[].capacityHours` của [`plan.json`](plan.json).
- **AI hỗ trợ, người chịu trách nhiệm:** được dùng AI để sinh code và test, nhưng người phụ trách phải đọc hiểu từng dòng trước khi mở PR, và người review là người thật.

## 5 vai trò

Mã TV1–TV5 khớp cột "Phụ trách" ở Tab 4 của [sheet thiết kế](../design/README.md).

| Mã | Vai trò | Sở hữu | Chức năng chính trong đặc tả |
|---|---|---|---|
| **TV1** | Tech Lead – Nền tảng & DevOps | Monorepo, Docker, CI/CD, đăng nhập OIDC và phiên, header bảo mật, thông báo, dữ liệu cá nhân, tải tệp, logging, Web Push, staging/production, phát hành | G05, U01, U03, U04, U12, B04, N09, N12, N13, N15 |
| **TV2** | Đội thi & Nộp bài | Cổng cuộc thi (API), đội thi và mã mời, soạn thảo đa phiên bản, khóa trường, kiểm tra liên kết SSRF, nộp bài, kết quả Lớp 2, đặt lịch cố vấn, lập đội từ phòng/Bảng tin | G01, G02, U02, U05–U10, N04 (tích hợp), N07 (lập đội), N08 |
| **TV3** | Ban Tổ Chức – Chấm điểm & Quản trị | Đơn vị tổ chức, cuộc thi và vòng thi, Giám khảo, COI, chấm điểm, công bố nguyên tử, cố vấn (phía BTC), quản trị ĐHĐN, nhật ký kiểm toán, kiểm duyệt, thống kê, Excel, chứng nhận | B01, B02, B06–B11, J01–J05, A01–A04, N10, N11, N14, N16 |
| **TV4** | Realtime – Phiên ghép đội & Bảng tin | Socket.IO, BullMQ, Outbox, thuật toán ghép phòng, phòng thảo luận, lựa chọn cuối phiên, báo cáo/chặn, Bảng tin và kênh kết nối, kiểm thử tải | N01–N07, U11, B03, G03 (API) |
| **TV5** | UX/UI – Cổng công khai & QA | Design system, component dùng chung, giao diện cổng cuộc thi, đăng nhập, Cổng BTC, 60/40, kết quả, Phiên ghép đội, Bảng tin, thông báo, kiểm thử tiếp cận và chấp nhận, kịch bản demo | G03, G04, B05, B12, giao diện N01–N05 |

Tên người thật điền vào `roles[].github` trong [`plan.json`](plan.json); khi đồng bộ, issue tự giao cho đúng người.

## Ma trận RACI cho các hoạt động chung

R = làm · A = chịu trách nhiệm cuối · C = được hỏi ý kiến · I = được báo

| Hoạt động | TV1 | TV2 | TV3 | TV4 | TV5 |
|---|:-:|:-:|:-:|:-:|:-:|
| Lập kế hoạch tuần, cập nhật `plan.json` | **A** | C | C | C | C |
| Sheet thiết kế (`docs/design/data/*.json`) | **A** | R (Tab 2) | R (Tab 1, 3) | R (Tab 2) | R (Tab 5) |
| Kiến trúc, ADR trong [06 · Tradeoff](06-tradeoff.md) | **A/R** | C | C | C | I |
| Schema Prisma và migration | **A** | R | R | R | I |
| Hợp đồng API của mảng mình | C | **A/R** | **A/R** | **A/R** | C |
| Wireframe và design system | I | C | C | C | **A/R** |
| Test QT1–QT12 | C | R | **A/R** | R | R |
| CI/CD, staging, production, phát hành | **A/R** | I | I | I | C |
| Kiểm thử tải Phiên ghép đội | R | I | I | **A/R** | I |
| Kiểm thử chấp nhận và kịch bản demo | C | R | R | R | **A/R** |

## Cặp review chéo

Mỗi PR cần **1 người duyệt** khác người viết. Code do AI sinh vẫn phải qua người review như code viết tay.

| Người viết | Người review chính | Người review dự phòng |
|---|---|---|
| TV1 | TV3 | TV4 |
| TV2 | TV4 | TV5 |
| TV3 | TV1 | TV2 |
| TV4 | TV2 | TV1 |
| TV5 | TV3 | TV2 |

PR đụng tới xác thực, phân quyền, dữ liệu cá nhân hoặc SSRF **bắt buộc có TV1 review**. PR thay đổi giao diện **bắt buộc có TV5 review**. Mục tiêu: PR được review trong vòng 12 giờ; PR trên đường găng được review trong ngày.

## Khi có người vắng hoặc quá tải

- Bảng tải công việc theo người và tuần nằm trong [02 · Danh sách task](02-tasks.md). Ô có dấu ⚠ là đang quá sức chứa.
- Người review dự phòng của một mảng nhận lại task khi chủ mảng vắng quá 1 ngày.
- Chuyển task: đổi `owner` trong `plan.json`, đổi người được giao trên issue, ghi lý do trong issue.
