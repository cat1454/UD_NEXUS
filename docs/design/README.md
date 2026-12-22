# Sheet thiết kế UD_NEXUS (Milestone 1)

Tài liệu thiết kế kỹ thuật Milestone 1 cho dự án UD_NEXUS (6 tab chính và phụ lục NCKH: hướng dẫn, phân tích yêu cầu, API, CSDL, kế hoạch task và thiết kế UI).

- **Tệp Excel `UD_NEXUS_Thiet-ke.xlsx`:** không lưu trong repo (tệp nhị phân làm các PR xung đột lẫn nhau). Lấy bản mới nhất ở *Actions → plan-check*, chọn lượt chạy mới nhất trên `develop`, tải artifact **UD_NEXUS_Thiet-ke** (giữ 90 ngày); mỗi PR sửa dữ liệu thiết kế cũng có artifact riêng để xem trước, nằm trong lượt chạy *pr-gate* của PR đó. Hoặc tự sinh: `python scripts/design/build_sheet.py`. Sau đó tải lên Google Sheets để cả nhóm và các bên liên quan cùng theo dõi.
- **Link Google Sheet:** https://docs.google.com/spreadsheets/d/14mCnpVevSQXUVuOndKNoUku2Pr3XyUHi/edit

| Tab | Markdown | Nguồn dữ liệu |
|---|---|---|
| 0 · Hướng dẫn | — | `scripts/design/build_sheet.py` |
| 1 · Phân tích yêu cầu | [01-phan-tich-yeu-cau.md](01-phan-tich-yeu-cau.md) | [`data/analysis.json`](data/analysis.json) |
| 2 · Tài liệu API (169 endpoint, 21 sự kiện Socket.IO) | [02-tai-lieu-api.md](02-tai-lieu-api.md) | [`data/api.json`](data/api.json) |
| 3 · Thiết kế CSDL (57 bảng, 20 quyết định) | [03-thiet-ke-csdl.md](03-thiet-ke-csdl.md) | [`data/db.json`](data/db.json) |
| 4 · Break tasks (194 task ≤ 4 giờ) | [04-break-tasks.md](04-break-tasks.md) | [`../project/plan.json`](../project/plan.json) |
| 5 · Thiết kế UI (47 màn hình, 13 luồng) | [05-thiet-ke-ui.md](05-thiet-ke-ui.md) | [`data/ui.json`](data/ui.json) |
| Phụ lục · NCKH & Lab-to-Market | [bo-sung-nckh.md](bo-sung-nckh.md) | Tổng hợp dẫn chiếu `R01–R10`, `QT13–QT17`, `API-135–149`, `API-155–157`, `SC-42–47` |
| Hợp đồng phân quyền NCKH (`T-151`) | [07-hop-dong-phan-quyen-nckh.md](07-hop-dong-phan-quyen-nckh.md) | Đối chiếu `QT13–QT17`, máy trạng thái, ma trận phân quyền theo endpoint, **18 ca kiểm thử** |
| Phân quyền toàn hệ thống và cây đơn vị (`T-430`) | [10-phan-quyen-toan-he-thong.md](10-phan-quyen-toan-he-thong.md) | Cây Đoàn – Hội – CLB, ai cấp và thu hồi vai trò, ma trận quyền, chỗ lệch với mã, ca kiểm thử |
| Đặc tả ghép phòng & bảng ca kiểm thử (`T-006`) | [06-phien-ghep-doi-test-cases.md](06-phien-ghep-doi-test-cases.md) | Thuật toán ghép phòng 1-1 & Đội–ứng viên, hợp đồng Socket.IO `WS-01–21`, **20 ca kiểm thử** |

Phần UI còn có:
- **Wireframe** low-fi: mở [`wireframes/index.html`](wireframes/index.html) bằng trình duyệt (15 màn hình chính, khung điện thoại 375 px và desktop 1280 px).
- **Design system:** [`design-system.md`](design-system.md) và biến CSS dùng chung [`tokens.css`](tokens.css) (màu đã kiểm tỷ lệ tương phản WCAG 2.2 AA, kiểu chữ tiếng Việt, component và trạng thái, ánh xạ sang Tailwind).
- **Quy ước chung giữa các tab** (tên bảng, enum, nhóm đường dẫn API, route): [`data/CONTRACT.md`](data/CONTRACT.md).

## Sửa thiết kế

1. Sửa tệp JSON tương ứng trong `data/` (hoặc `docs/project/plan.json` với Tab 4) qua Pull Request.
2. Chạy `python scripts/design/build_sheet.py` (cần `pip install openpyxl`). Script dừng nếu các tab không nhất quán, ví dụ chức năng chưa có endpoint, màn hình hoặc task, khóa ngoại trỏ tới bảng không tồn tại, hay wireframe bị thiếu.
3. Commit JSON và Markdown vừa sinh. **Không commit tệp Excel** (đã nằm trong `.gitignore`). CI chạy `build_sheet.py --check` để báo khi Markdown lệch dữ liệu, rồi sinh tệp Excel và đính kèm thành artifact của lượt chạy.

Tệp Excel có công thức ở Tab 4 mục 4.1 (tổng giờ theo tuần và milestone). Google Sheets tự tính khi mở; Excel tính lại khi lưu.
