# 07 · Làm việc với GitHub Issues, Milestones và GitHub Project

`plan.json` là nguồn dữ liệu gốc. Script `scripts/project/plan.mjs` chuyển nó lên GitHub:

| Trong plan.json | Trên GitHub |
|---|---|
| `milestones[]` | Milestone của repo, hạn chót là ngày cuối của tuần cuối milestone |
| `tasks[]` | Issue tiêu đề `[T-23] Tạo đội, mã mời... (U05)`, kèm tiêu chí hoàn thành dạng checklist |
| `type`, `area`, giai đoạn | Nhãn `type:*`, `area:*`, `phase:pilot` / `phase:v1` |
| `roles[].github` | Người được giao issue |
| `sprint`, `estimate`, `priority`, `area`, `owner` | Các trường *Tuần*, *Ước lượng (giờ)*, *Độ ưu tiên*, *Mảng*, *Phụ trách* trên GitHub Project; item mới đặt Status ở cột Backlog |

## Thiết lập lần đầu (TV1 làm, khoảng 15 phút)

1. Cài [GitHub CLI](https://cli.github.com/), đăng nhập và cấp quyền Project:
   ```bash
   gh auth login
   gh auth refresh -s project
   ```
2. Điền `roles[].github` trong `plan.json` (và chỉnh ngày các tuần trong `sprints[]` nếu cần), sinh lại tài liệu:
   ```bash
   node scripts/project/plan.mjs validate
   node scripts/project/plan.mjs render
   ```
3. Chạy thử để xem sẽ tạo những gì (chỉ đọc, không thay đổi GitHub):
   ```bash
   node scripts/project/plan.mjs sync
   ```
4. Tạo thật:
   ```bash
   node scripts/project/plan.mjs sync --apply
   ```
   Lần đầu sẽ tạo khoảng 25 nhãn, 4 milestone, 140 issue và một GitHub Project liên kết với repo. Mỗi issue cần vài lệnh gọi GitHub nên toàn bộ mất khoảng 10–15 phút. Nếu bị ngắt giữa chừng thì cứ chạy lại: script chỉ tạo phần còn thiếu.
   Nếu cuối lượt chạy báo một số task "chưa đặt đủ trường" (thường do GitHub giới hạn tần suất), chạy đúng lệnh script in ra, dạng `sync --apply --refresh-fields=T-12,T-40`, để đặt lại trường cho riêng các task đó.
5. Chỉnh tay trên giao diện GitHub những thứ CLI không làm được (mục bên dưới).

Chỉ muốn tạo issue mà không đụng tới Project thì thêm `--no-project`.

## Chỉnh tay trên GitHub Project

GitHub CLI chưa sửa được các lựa chọn của trường *Status* và chưa tạo được view, nên làm tay một lần:

1. **Trường Status:** board theo biểu mẫu có 5 cột — đổi các lựa chọn thành **Backlog, Todo, In progress, In review, Done** (script đặt item mới vào cột có tên chứa "backlog").
2. **Các view nên tạo:**
   - **Tuần này** (Board): nhóm theo *Status*, lọc `Tuần:W1` (đổi theo tuần hiện tại).
   - **Theo người** (Board): nhóm cột theo *Phụ trách*, để thấy ai đang ôm bao nhiêu việc.
   - **Toàn bộ kế hoạch** (Table): nhóm theo *Milestone*, hiện cột *Tuần*, *Ước lượng (giờ)*, *Độ ưu tiên*, *Mảng*; bật tổng của *Ước lượng (giờ)*.
   - **Đường găng** (Table): lọc `label:priority:cao -Status:Done`, sắp theo *Tuần*.
3. **Workflows có sẵn** (menu ⋯ → Workflows), bật:
   - *Item closed* → đặt Status = Done.
   - *Pull request merged* → đặt Status = Done.
   - *Auto-add to project*: tự thêm issue mới của repo có nhãn `type:bug` (lỗi phát sinh trong lúc làm).
4. **Branch protection** cho `main` và `develop` (Settings → Branches): bắt buộc CI xanh và 1 review, cấm push thẳng.

## Một ngày làm việc với một task

1. Trên GitHub Project, kéo issue của mình từ *Todo* sang *In progress*.
2. Tạo nhánh từ `develop` có mã task:
   ```bash
   git switch develop && git pull
   git switch -c feat/T-23-ma-moi-doi-thi
   ```
3. Commit theo Conventional Commits, có mã task: `feat(team): sinh mã mời Crockford Base32 (T-23)`.
4. Mở PR vào `develop` theo mẫu; dòng `Closes #<số issue>` để issue tự đóng khi merge. Chuyển issue sang *In review*.
5. Người review duyệt, CI xanh thì merge. Issue tự đóng và chuyển sang *Done*.

Lỗi phát sinh thì mở issue bằng mẫu **Báo lỗi**. Việc mới ngoài kế hoạch thì thêm vào `plan.json` (xem dưới), không mở issue trống.

## Thay đổi kế hoạch

| Muốn | Làm |
|---|---|
| Thêm task | Thêm vào `tasks[]` với mã mới (T-141, T-142…), ước lượng ≤ 4 giờ, `render`, mở PR. Sau khi merge, TV1 chạy `sync --apply`, script chỉ tạo issue mới. |
| Đổi sprint, ước lượng, người phụ trách của task đã có issue | Sửa `plan.json` qua PR để tài liệu đúng, **và** sửa tương ứng trên GitHub Project. Script không ghi đè issue đã có để tránh mất thảo luận của nhóm. |
| Bỏ task | Xóa khỏi `plan.json` qua PR, đóng issue với lý do "not planned". |
| Đổi lịch tuần | Sửa `sprints[]` (start, end, capacityHours), `render`. Hạn milestone đã tạo trên GitHub phải sửa tay. |

Workflow `plan-check` chạy trên mọi PR sửa `docs/project/` hoặc `scripts/project/`. Nó báo lỗi nếu `plan.json` sai (trùng mã, phụ thuộc vào task ở sprint sau, chức năng trong đặc tả chưa có task nào…) hoặc `02-tasks.md` chưa được sinh lại.
