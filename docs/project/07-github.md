# 07 · Quy chuẩn GitHub Issues, Milestones và GitHub Project

`plan.json` là nguồn dữ liệu gốc. Script `scripts/project/plan.mjs` chuyển nó lên GitHub Repo (`https://github.com/cat1454/UD_NEXUS`) và GitHub Project #3 ([`UD_NEXUS — Delivery Board`](https://github.com/users/cat1454/projects/3)) theo đúng quy chuẩn nhóm:

| Trong plan.json | Trên GitHub |
|---|---|
| `milestones[]` | Milestone của repo, hạn chót là ngày cuối của tuần cuối milestone |
| `tasks[]` | **1 task = 1 issue**; toàn bộ 163 task (`T-001`–`T-140`, 16 task NCKH `T-151`–`T-166`, 5 task giao diện `T-183`–`T-187`, `T-190` và `T-277`) có số trong mã task trùng số issue GitHub (ví dụ `T-062` ↔ `#62`, `T-151` ↔ `#151`) |
| `type`, `scope` | Bộ **6 label chuẩn**: `feature` / `bug` / `chore` + `fe` / `be` (task full-stack nhỏ gắn cả `be`, `fe`; task tài liệu/thiết kế chỉ gắn **`docs`**) |
| `roles[].github` | **Đúng 1 assignee** mỗi issue (task cần 2 người phải tách thành 2 issue) |
| `sprint`, `estimate`, `priority`, `area`, `owner` | Các trường *Tuần*, ***Target date*** (mặc định ngày cuối tuần `sprint.end`), *Độ ưu tiên*, *Mảng*, *Phụ trách*, *Ước lượng (giờ)* trên GitHub Project; item mới đặt Status ở cột **Backlog** |

## Quy ước 5 cột trạng thái trên Board

| Cột | Ý nghĩa |
|---|---|
| **Backlog** | Đã ghi nhận trên board, chưa tới tuần làm hoặc chưa đủ thông tin/điều kiện |
| **Ready** | Đã đủ **1 assignee, label chuẩn và `Target date`**, sẵn sàng kéo vào làm |
| **In progress** | Đang thực hiện; **mỗi thành viên tối đa 2 item cùng lúc** |
| **In review** | Đã mở Pull Request vào `develop` (CI xanh), đang chờ review & approve |
| **Done** | PR đã merge (hoặc tài liệu đã hoàn tất kèm link trong issue) và **issue đã đóng** |

> Chính **assignee tự cập nhật trạng thái** issue mình phụ trách khi bắt đầu làm hoặc mở PR.

## Thiết lập lần đầu (TV1 · Trưởng nhóm làm, khoảng 15 phút)

1. Cài [GitHub CLI](https://cli.github.com/), đăng nhập và cấp quyền Project:
   ```bash
   gh auth login
   gh auth refresh -s project
   ```
2. Kiểm tra `plan.json` (đã chốt đủ 5 thành viên trong `roles[].member`, `github`, `share`) và sinh lại tài liệu:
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
   Đã tạo 6 label chuẩn (`feature`, `bug`, `chore`, `fe`, `be`, `docs`), 4 milestone, toàn bộ 163 issue (`#1`–`#140`, `#151`–`#166`, `#183`–`#187`, `#190` và `#277`, mỗi task ≤ 4 giờ, chặt hơn trần 2 ngày làm việc) và đồng bộ lên GitHub Project #3 kèm trường `Target date`. Khi chạy lại `sync --apply`, script chỉ tạo phần còn thiếu.
   Nếu cuối lượt chạy báo một số task "chưa đặt đủ trường" (thường do GitHub giới hạn tần suất), chạy đúng lệnh script in ra, dạng `sync --apply --refresh-fields=T-012,T-040`, để đặt lại trường cho riêng các task đó.
5. Chỉnh tay trên giao diện GitHub những thứ CLI không làm được (mục bên dưới).

Chỉ muốn tạo issue mà không đụng tới Project thì thêm `--no-project`.

## Chỉnh tay trên GitHub Project

GitHub CLI chưa sửa được các lựa chọn của trường *Status* và chưa tạo được view, nên TV1 làm tay một lần:

1. **Trường Status (5 cột):** đổi các lựa chọn thành **Backlog, Ready, In progress, In review, Done** (script đặt item mới vào cột có tên chứa "backlog").
2. **Các view nên tạo:**
   - **Tuần này** (Board): nhóm theo *Status*, lọc `Tuần:W1` (đổi theo tuần hiện tại).
   - **Theo người** (Board): nhóm cột theo *Phụ trách*, để thấy ai đang ôm quá 2 item *In progress* hay quá giờ.
   - **Toàn bộ kế hoạch** (Table): nhóm theo *Milestone*, hiện cột *Tuần*, *Target date*, *Ước lượng (giờ)*, *Độ ưu tiên*, *Mảng*; bật tổng của *Ước lượng (giờ)*.
   - **Quá hạn / Rà soát đầu tuần** (Table): lọc `-Status:Done`, sắp theo *Target date* tăng dần.
3. **Workflows có sẵn** (menu ⋯ → Workflows), bật:
   - *Item closed* → đặt Status = Done.
   - *Pull request merged* → đặt Status = Done.
   - *Auto-add to project*: tự thêm issue mới của repo có nhãn `bug` (lỗi phát sinh trong lúc làm).
4. **Bảo vệ nhánh** `main` và `develop`:
   - *Branch protection* (Settings → Branches): bật *Require status checks to pass before merging* với các check bắt buộc `pr-body-and-image`, `pr-cross-review`, `plan` (cả ba từ job duy nhất của `.github/workflows/pr-gate.yml`) và `build-test`, `db-migrate`, `compose-smoke` (từ `ci.yml`, `T-010`; GitHub chỉ cho chọn check đã chạy ít nhất một lần, nên thêm sau khi `ci.yml` vào `develop`); bật *Require branches to be up to date before merging*; bật *Do not allow bypassing the above settings* để CI bắt buộc với cả admin.
   - *Ruleset* `review-main-develop` (Settings → Rules → Rulesets) cho `main` và `develop`: *Require a pull request before merging* với 1 approve, *Require review from Code Owners* (`.github/CODEOWNERS` khóa quyền review cho `@cat1454`, `@lacachua`, `@hmngoc476`), *Dismiss stale approvals*; cấm xóa nhánh và force push. **Bypass list:** vai trò *Repository admin* (chỉ `@cat1454`) ở chế độ *For pull requests only*, để Phú merge PR của mình mà không cần approve, vẫn phải qua CI và không push thẳng được.

## Quy trình làm việc hằng ngày với một issue

1. **Định danh Git:** đảm bảo máy đã cấu hình `git config user.name` và `git config user.email` trùng khớp đúng tài khoản GitHub đã khai trong `docs/project/plan.json`.
2. Trên GitHub Project, tự kéo issue của mình từ **Ready** sang **In progress** (giữ tối đa 2 item cùng lúc).
3. Tạo nhánh từ `develop` theo chuẩn **`<loại>/<số-task>-<mô-tả-tiếng-Anh>`** (ví dụ cho issue #21):
   ```bash
   git switch develop && git pull
   git switch -c feature/21-create-team-invite-code
   ```
4. Commit theo Conventional Commits, kèm mã task: `feat(team): sinh mã mời Crockford Base32 (T-021)`.
5. Mở **1 PR cho 1 issue** vào `develop` theo mẫu `.github/pull_request_template.md`, bắt buộc ghi **`Closes #<số issue>`**, **`**Task:** T-xxx`**, các bước kiểm tra và **kéo-thả ít nhất 1 ảnh chụp minh chứng** (ảnh giao diện 375px/1280px hoặc ảnh chạy pass test/Swagger), rồi tự kéo issue sang **In review**.
6. **Review & merge (chỉ Phú `@cat1454`, Tuyền `@lacachua`, Ngọc `@hmngoc476` được quyền review):** workflow `pr-gate` tự gắn **Tuyền và Ngọc** cho mọi PR (trừ chính tác giả), PR của thành viên gắn thêm **Phú**. Quy tắc nằm ở `scripts/project/review-gate.mjs`:
   - PR của **Thư, Đạt, Tuyền, Ngọc** → merge khi **Phú (`@cat1454`)** approve trên commit mới nhất; approve của Phú ghi đè yêu cầu sửa của Tuyền hoặc Ngọc.
   - PR của **Phú (`TV1`)** → chỉ cần CI đạt; góp ý của Tuyền, Ngọc không chặn merge.
   Khi đủ điều kiện và merge, issue tự đóng và chuyển sang **Done**.
   *(Với task tài liệu chỉ gắn `docs` không có code: dán link tài liệu đã hoàn tất vào comment của issue, đóng issue và chuyển sang **Done**.)*

Lỗi phát sinh thì mở issue bằng mẫu **Báo lỗi** (nhãn `bug` + gắn thêm `fe` hoặc `be`). Việc mới ngoài kế hoạch thì thêm vào `plan.json` (xem dưới), không mở issue trống thiếu assignee/Target date.

## Rà soát đầu tuần của Trưởng nhóm (`TV1`)

Sáng Thứ Hai mỗi tuần, Trưởng nhóm kiểm tra toàn bộ board trước khi bắt đầu tuần mới:

- [ ] Mọi issue dự kiến làm trong tuần đã chuyển sang **Ready** với đủ **1 assignee, đúng bộ label chuẩn và có `Target date`**.
- [ ] Không có item nào bị bỏ quên ở **In progress** (treo quá 1 ngày hoặc quá `Target date`); không thành viên nào giữ quá **2 item In progress**.
- [ ] Tổng giờ tuần của từng thành viên khớp tỷ trọng **40% / 20% / 20% / 10% / 10%** và không vượt sức chứa.

## Thay đổi kế hoạch

| Muốn | Làm |
|---|---|
| Thêm task | Thêm vào `tasks[]` với mã mới (`T-141`, `T-142`…), có `scope` (`be`/`fe`/`fullstack`/`docs`), ước lượng ≤ 4 giờ, chạy `render`, mở PR. Sau khi merge, TV1 chạy `sync --apply`, script chỉ tạo issue mới. |
| Đổi tuần, ước lượng, người phụ trách của task đã có issue | Sửa `plan.json` qua PR để tài liệu đúng, **và** sửa tương ứng trên GitHub Project (kể cả `Target date`). Script không ghi đè issue đã có để tránh mất thảo luận của nhóm. |
| Thêm hoặc đổi phụ thuộc | Lấy danh sách trực tiếp từ `tasks[].depends`. Sau khi có số issue, cập nhật dòng **Phụ thuộc** và quan hệ **Blocked by** của issue làm sau. Mở issue làm trước để kiểm tra quan hệ **Blocking** tương ứng. |
| Bỏ task | Xóa khỏi `plan.json` qua PR, đóng issue với lý do "not planned". |
| Đổi lịch tuần | Sửa `sprints[]` (`start`, `end`, `capacityHours`), chạy `render`. Hạn milestone và `Target date` đã tạo trên GitHub cập nhật tương ứng. |

Bộ kiểm tra kế hoạch (`.github/actions/plan-check`) chạy trong job `pr-body-and-image` của `pr-gate` khi PR sửa `docs/project/`, `docs/design/`, `scripts/project/`, `scripts/design/` hoặc cấu hình review (danh sách đầy đủ ở `scripts/project/plan-scope.mjs`), rồi ghi kết quả vào commit status `plan`. PR không sửa các tệp đó được ghi `plan` đạt ngay. Gộp vào một job vì GitHub tính mỗi job tròn lên 1 phút Actions. Workflow `plan-check` chạy lại bộ kiểm tra khi các tệp đó được push lên `develop` hoặc `main`. Bộ kiểm tra báo lỗi nếu `plan.json` sai (trùng mã, phụ thuộc vào task ở tuần sau, tổng `roles[].share ≠ 1`, chức năng trong đặc tả chưa có task nào…), `02-tasks.md` chưa được sinh lại, hoặc các tab và Markdown thiết kế lệch dữ liệu nguồn.
