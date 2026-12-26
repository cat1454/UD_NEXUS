# Kế hoạch dự án UD_NEXUS

Kế hoạch triển khai tốc độ cao tới **demo 09/01/2027** cho nhóm 5 người, dựa trên đặc tả [`UD_NEXUS_Dac-ta-de-tai.xlsx`](../../UD_NEXUS_Dac-ta-de-tai.xlsx) và [sheet thiết kế](../design/README.md). Tất cả ở dạng Markdown để ai cũng đọc và sửa được qua Pull Request, đồng thời đồng bộ được lên GitHub Issues và GitHub Project.

| Tài liệu | Nội dung |
|---|---|
| [01 · Milestone](01-milestones.md) | Lộ trình 6 tuần, 4 milestone, cổng kiểm soát, đường găng |
| [02 · Danh sách task](02-tasks.md) | 194 task (mỗi task ≤ 4 giờ) kèm tuần, ưu tiên, phụ thuộc, người phụ trách, tải giờ theo người — **tự sinh** từ `plan.json` |
| [03 · Phân công](03-phan-cong.md) | 5 vai trò TV1–TV5, phạm vi sở hữu, ma trận RACI, cặp review chéo |
| [04 · Phương pháp](04-phuong-phap.md) | Nhịp tuần, Definition of Ready/Done, nhánh và PR, phương pháp thiết kế, kiểm thử, làm việc với AI |
| [05 · Triển khai](05-trien-khai.md) | Môi trường, CI/CD, phát hành, sao lưu, runbook Phiên ghép đội |
| [06 · Tradeoff và rủi ro](06-tradeoff.md) | Quyết định kiến trúc (ADR), sổ rủi ro |
| [07 · GitHub](07-github.md) | Board 5 cột, trường Project, lệnh đồng bộ, thay đổi kế hoạch |
| [08 · Tiến độ và lộ trình](08-tien-do-va-lo-trinh.md) | Khoảng thiếu đến MVP, tải từng người, dự báo đến demo và danh sách kiểm tra khi họp |
| [12 · Vận hành toàn hệ thống](12-van-hanh-he-thong.md) | Vai trò, luồng từ mở đơn vị đến lưu trữ, phần đã có, đang làm và kế hoạch |
| [Kịch bản demo 09/01/2027 (T-140)](kich-ban-demo-t140.md) | Kịch bản demo 15 phút, slide offline/PDF 16:9, video dự phòng, Q&A và biên bản diễn tập |
| [`plan.json`](plan.json) | Nguồn dữ liệu duy nhất của tuần, milestone, task, vai trò |

## Trạng thái thiết lập GitHub

1. **Thành viên & GitHub (`TV1–TV5`):** đã chốt trong [`plan.json`](plan.json) (xem [03 · Phân công](03-phan-cong.md)).
2. **Milestones, Issues & Board:** đã đồng bộ 4 milestone và toàn bộ 163 issue (`#1`–`#140`, 16 task NCKH `#151`–`#166`, 5 task giao diện `#183`–`#187`, `#190` và `#277`) lên [`cat1454/UD_NEXUS`](https://github.com/cat1454/UD_NEXUS/issues) và [`GitHub Project #3`](https://github.com/users/cat1454/projects/3), đã điền đầy đủ liên kết trong `plan.json` và Tab 4.
3. **Cổng kiểm soát PR:** đã cấu hình `.github/CODEOWNERS`, `.github/pull_request_template.md` và `.github/workflows/pr-gate.yml` (chỉ Phú, Tuyền, Ngọc được review; Tuyền và Ngọc được gắn mọi PR, Phú approve chốt; PR body chuẩn + ảnh chụp minh chứng).

## Lệnh thường dùng

```bash
node scripts/project/plan.mjs validate          # kiểm tra plan.json (task ≤ 4 giờ, phụ thuộc, tải giờ)
node scripts/project/plan.mjs render            # sinh lại 02-tasks.md
node scripts/project/plan.mjs sync              # chạy thử đồng bộ GitHub (chỉ đọc)
node scripts/project/plan.mjs sync --apply      # tạo nhãn, milestone, issue và Project còn thiếu
node --test "scripts/project/*.test.mjs"        # test của bộ công cụ
python scripts/design/build_sheet.py            # sinh lại sheet thiết kế và Markdown trong docs/design
```

Yêu cầu: Node.js 20 trở lên, [GitHub CLI](https://cli.github.com/) đã đăng nhập với quyền `project` (`gh auth refresh -s project`), Python 3.10+ với `openpyxl` cho sheet thiết kế.

## Nguyên tắc

- **Đổi phạm vi, ước lượng hay tuần thì sửa `plan.json` qua PR**, không sửa `02-tasks.md` hay Tab 4 bằng tay. CI báo nếu lệch.
- **Thảo luận và tiến độ của từng task nằm trên issue GitHub.**
- Quyết định kỹ thuật mới được ghi thành một mục trong [06 · Tradeoff](06-tradeoff.md) trước khi làm.
