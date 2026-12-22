# 04 · Phương pháp làm việc

## Nhịp làm việc (Scrum gọn, chu kỳ 1 tuần)

Còn 6 tuần đến demo nên mỗi tuần là một chu kỳ ngắn; chỉ giữ những buổi họp thật sự cần:

| Sự kiện | Khi nào | Thời lượng | Đầu ra |
|---|---|---|---|
| **Lập kế hoạch tuần & rà board (TV1)** | Thứ Hai đầu tuần | 30 phút | TV1 rà toàn bộ board: mọi issue kéo từ *Backlog* sang *Ready* đều có đủ **1 assignee, label chuẩn và Target date**; không có item *In progress* bị bỏ quên; mỗi người xác nhận tải giờ theo tỷ trọng 40/20/20/10/10 |
| **Cập nhật hằng ngày (không họp)** | Mỗi tối, trong nhóm chat | 3 câu | Hôm nay làm gì, mai làm gì, đang bị chặn bởi gì |
| **Gỡ vướng** | Khi có người bị chặn quá 1 ngày | 15 phút | Người hỗ trợ và hạn gỡ |
| **Review tuần** | Chủ nhật cuối tuần | 30 phút | Demo trên staging, TV1 xác nhận cổng milestone nếu có |
| **Retro** | Ngay sau review | 15 phút | Tối đa 2 việc cần đổi ở tuần sau, ghi vào issue |

Trong tuần, công việc chạy theo bảng Kanban 5 cột trên GitHub Project: **Backlog → Ready → In progress → In review → Done**. Chính **assignee tự cập nhật trạng thái** issue mình phụ trách; mỗi người **giữ tối đa 2 item ở cột In progress** cùng lúc.

## Definition of Ready: issue được kéo từ Backlog sang Ready khi

- Là issue trong repo và đã có mặt trên GitHub Project board (kể cả task phân tích và tài liệu thiết kế).
- Có **đúng 1 assignee** (việc cần 2 người phải tách thành 2 issue riêng), **đủ label chuẩn** (`feature`/`bug`/`chore` + `fe`/`be`, hoặc chỉ `docs` cho tài liệu) và có **`Target date`**.
- Kích thước gọn: hoàn thành trong **≤ 4 giờ** (chặt hơn trần 2 ngày làm việc); có tiêu chí hoàn thành rõ ràng.
- Các task phụ thuộc đã xong (hoặc xong ở đầu tuần); đã có wireframe (Tab 5) với task UI và hợp đồng API (Tab 2) với task API trong [sheet thiết kế](../design/README.md).

## Definition of Done: task chỉ được đóng khi

- [ ] Đạt mọi tiêu chí hoàn thành trong issue.
- [ ] Người phụ trách đọc hiểu toàn bộ code, kể cả phần do AI sinh, và giải thích được khi review.
- [ ] Có test: test đơn vị cho logic nghiệp vụ, test tích hợp cho API, E2E cho luồng chính. Quy tắc QT liên quan có cả ca hợp lệ và ca vi phạm.
- [ ] CI xanh (lint, typecheck, build, test).
- [ ] Đầu vào được kiểm tra bằng lược đồ Zod; lỗi trả về có hướng dẫn khắc phục.
- [ ] Không có bí mật trong mã nguồn, không có `console.log` gỡ lỗi.
- [ ] Giao diện đạt WCAG 2.2 AA (kiểm tra bằng axe) và chạy tốt trên màn hình 375 px với màn hình của sinh viên.
- [ ] Tài liệu API (OpenAPI) cập nhật; quyết định kỹ thuật mới đã ghi vào [06 · Tradeoff](06-tradeoff.md).
- [ ] PR điền đủ mẫu chuẩn (có `Closes #<số issue>`, `**Task:** T-xxx`, các bước kiểm tra và **ít nhất 1 ảnh chụp minh chứng**), đã được gắn Tuyền `@lacachua` và Ngọc `@hmngoc476` review, có approve chốt của Phú `@cat1454` (PR của Phú chỉ cần CI đạt) và đã merge vào `develop`, chạy thử trên staging (hoặc tài liệu đã hoàn tất kèm link trong issue và đã đóng).

## Quy trình nhánh và Pull Request

```
main      ← nhánh phát hành (Thí điểm, v1.0), gắn tag, cấm push thẳng
develop   ← nhánh tích hợp; mọi PR vào đây; tự triển khai Staging, cấm push thẳng
feature/21-create-team-invite-code   ← 1 PR cho 1 issue, tách từ develop theo số issue GitHub
```

- **1 PR = 1 issue:** đặt tên nhánh theo chuẩn **`<loại>/<số-task>-<mô-tả-tiếng-Anh>`** (dùng đúng số issue trên GitHub).
- **Định danh commit:** mọi thành viên bắt buộc cấu hình `git config user.name` và `git config user.email` khớp đúng tài khoản GitHub đã khai trong `docs/project/plan.json` (`roles[].github`).
- Commit theo [Conventional Commits](https://www.conventionalcommits.org/): `feat(team): tạo mã mời Crockford Base32 (T-021)`.
- Mô tả PR dùng mẫu `.github/pull_request_template.md`, **bắt buộc có `Closes #<số issue>`, `**Task:** T-xxx`, hướng dẫn kiểm tra và tối thiểu 1 ảnh chụp minh chứng** (ảnh giao diện 375px/1280px với FE, hoặc ảnh kết quả test/Swagger với BE/Infra/Docs). Workflow `.github/workflows/pr-gate.yml` tự động chặn merge nếu thiếu.
- PR nên nhỏ (dưới khoảng 400 dòng thay đổi). Task lớn hơn 4 giờ (hoặc vượt 2 ngày làm việc) phải tách thành nhiều issue/PR độc lập.
- **Chỉ 3 thành viên được quyền review & approve PR (`Phú @cat1454`, `Tuyền @lacachua`, `Ngọc @hmngoc476`):** mọi PR tự gắn `Tuyền` và `Ngọc` review; PR của `TV2–TV5` merge khi **`TV1` (`Phú`) approve** trên commit mới nhất (ghi đè yêu cầu sửa của Tuyền/Ngọc); PR của `TV1` chỉ cần CI đạt (xem bảng chi tiết ở [03 · Phân công](03-phan-cong.md)). Không bỏ qua CI và không push thẳng vào `main` / `develop`.

## Phương pháp thiết kế

1. **Bắt đầu từ đặc tả:** mỗi task ghi rõ mã chức năng (G01, U05…) và quy tắc QT liên quan. Khi thấy đặc tả mâu thuẫn hoặc thiếu thì mở issue nhãn `docs`, chưa tự ý quyết.
2. **Hợp đồng API trước (API-first):** viết lược đồ Zod và endpoint trước, sinh OpenAPI, cho người làm giao diện review, rồi mới cài đặt. Giao diện có thể làm song song với dữ liệu giả theo hợp đồng.
3. **Quy tắc nghiệp vụ nằm trong `packages/core`:** logic như QT3 (liên trường), QT5 (định danh song phương), QT9 (COI) viết thành hàm thuần, không phụ thuộc Next.js hay Prisma. Nhờ vậy test nhanh và dùng chung được cho Web, Realtime, Worker.
4. **Máy trạng thái cho vòng đời:** cuộc thi, bài nộp, kết quả, đề tài NCKH (`research_projects.status`), Phiên ghép đội và kênh trao đổi đều có máy trạng thái tường minh (`T-024`, `T-155`–`T-158`); không cập nhật trạng thái tùy ý.
5. **Giao diện:** mobile-first cho màn hình của sinh viên, desktop-first cho Cổng BTC và Giám khảo. Mọi màn hình xuất phát từ wireframe (`T-007`) và component của design system (`T-037`).
6. **Ghi quyết định (ADR):** mọi lựa chọn có tradeoff (thư viện, cách lưu trữ, cách ghép phòng…) ghi một mục ngắn trong [06 · Tradeoff](06-tradeoff.md): bối cảnh, phương án, lựa chọn, hệ quả.

## Chiến lược kiểm thử

| Tầng | Công cụ | Phạm vi | Ai viết |
|---|---|---|---|
| Đơn vị | Vitest | Hàm trong `packages/core`: `QT1–QT17`, thuật toán ghép phòng, chuẩn hóa mã mời, kiểm tra SSRF | Chủ task |
| Tích hợp | Vitest + PostgreSQL/Redis trong container | API Route Handler, giao dịch, Outbox, quyền truy cập | Chủ task |
| Đầu-cuối | Playwright | Luồng Thí điểm: đăng nhập → lập đội → nộp bài → chấm → công bố; Phiên ghép đội (đồng hồ giả lập); Bảng tin | Chủ mảng, TV5 tổng hợp |
| Tiếp cận | axe + kiểm tra thủ công bằng bàn phím và trình đọc màn hình | Các luồng của sinh viên và Giám khảo | TV5 |
| Tải | k6 | 1.000 kết nối WebSocket vào phiên thử | TV1 |

Mục tiêu: mỗi QT có ít nhất 1 ca hợp lệ và 1 ca vi phạm ([ma trận T-120](ma-tran-kiem-thu-t120.md)). Không chạy E2E với dịch vụ OAuth thật, mà dùng đăng nhập giả lập ở chế độ phát triển.

## Ước lượng và theo dõi

- Ước lượng bằng **giờ**, ghi trong `plan.json` và trường *Ước lượng (giờ)* trên GitHub Project. Ước lượng đã tính tới việc dùng AI hỗ trợ.
- Mỗi task **≤ 4 giờ** (script `validate` báo lỗi nếu vượt); task lớn hơn phải tách nhỏ.
- Cuối mỗi tuần, so ước lượng với thực tế trong buổi retro. Nếu cả nhóm lệch hơn 30% thì chỉnh `sprints[].capacityHours` của các tuần sau.

## Khi bị trễ

1. Báo trong cập nhật hằng ngày ngay khi thấy có thể trễ hơn 1 ngày.
2. Ưu tiên cứu task trên **đường găng** (xem [01 · Milestone](01-milestones.md#đường-găng-critical-path)).
3. Cắt phạm vi theo thứ tự: chức năng v1.0 → phần trau chuốt giao diện → chức năng Thí điểm không nằm trên đường găng. **Không cắt** test của QT và các yêu cầu bảo mật.
4. Mọi thay đổi phạm vi được ghi bằng PR sửa `plan.json`, có TV1 duyệt.
