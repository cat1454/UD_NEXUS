# 04 · Phương pháp làm việc

## Nhịp làm việc (Scrum gọn, chu kỳ 1 tuần)

Còn 6 tuần đến demo nên mỗi tuần là một chu kỳ ngắn; chỉ giữ những buổi họp thật sự cần:

| Sự kiện | Khi nào | Thời lượng | Đầu ra |
|---|---|---|---|
| **Lập kế hoạch tuần** | Thứ Hai đầu tuần | 30 phút | Các issue của tuần (trường *Tuần* trên GitHub Project) chuyển từ *Backlog* sang *Todo*, mỗi người xác nhận số giờ của mình |
| **Cập nhật hằng ngày (không họp)** | Mỗi tối, trong nhóm chat | 3 câu | Hôm nay làm gì, mai làm gì, đang bị chặn bởi gì |
| **Gỡ vướng** | Khi có người bị chặn quá 1 ngày | 15 phút | Người hỗ trợ và hạn gỡ |
| **Review tuần** | Chủ nhật cuối tuần | 30 phút | Demo trên staging, TV1 xác nhận cổng milestone nếu có |
| **Retro** | Ngay sau review | 15 phút | Tối đa 2 việc cần đổi ở tuần sau, ghi vào issue |

Trong tuần, công việc chạy theo kiểu Kanban trên GitHub Project: *Backlog → Todo → In progress → In review → Done*. Mỗi người **không giữ quá 2 issue ở cột In progress** cùng lúc.

## Definition of Ready: task được kéo vào tuần khi

- Có issue với tiêu chí hoàn thành rõ ràng (tự sinh từ `plan.json`).
- Các task phụ thuộc đã xong, hoặc sẽ xong ở đầu tuần.
- Đã có wireframe (Tab 5) với task có giao diện và hợp đồng API (Tab 2) với task có API trong [sheet thiết kế](../design/README.md).

## Definition of Done: task chỉ được đóng khi

- [ ] Đạt mọi tiêu chí hoàn thành trong issue.
- [ ] Người phụ trách đọc hiểu toàn bộ code, kể cả phần do AI sinh, và giải thích được khi review.
- [ ] Có test: test đơn vị cho logic nghiệp vụ, test tích hợp cho API, E2E cho luồng chính. Quy tắc QT liên quan có cả ca hợp lệ và ca vi phạm.
- [ ] CI xanh (lint, typecheck, build, test).
- [ ] Đầu vào được kiểm tra bằng lược đồ Zod; lỗi trả về có hướng dẫn khắc phục.
- [ ] Không có bí mật trong mã nguồn, không có `console.log` gỡ lỗi.
- [ ] Giao diện đạt WCAG 2.2 AA (kiểm tra bằng axe) và chạy tốt trên màn hình 375 px với màn hình của sinh viên.
- [ ] Tài liệu API (OpenAPI) cập nhật; quyết định kỹ thuật mới đã ghi vào [06 · Tradeoff](06-tradeoff.md).
- [ ] PR được 1 người review duyệt và merge vào `develop`; đã chạy thử trên staging.

## Quy trình nhánh và Pull Request

```
main      ← chỉ nhận merge từ develop khi phát hành (Thí điểm, v1.0), gắn tag
develop   ← nhánh tích hợp; mọi PR tính năng vào đây; tự triển khai lên staging
feat/T-23-ma-moi-doi-thi   ← một nhánh cho một task, tách từ develop
fix/T-24-chuan-hoa-ma      ← sửa lỗi
```

- Tên nhánh bắt đầu bằng mã task để GitHub Project và lịch sử git khớp nhau.
- Commit theo [Conventional Commits](https://www.conventionalcommits.org/): `feat(team): tạo mã mời Crockford Base32 (T-23)`.
- Mô tả PR có dòng `Closes #<số issue>` để issue tự đóng khi merge. Dùng mẫu PR trong `.github/pull_request_template.md`.
- PR nên nhỏ (dưới khoảng 400 dòng thay đổi). Task lớn thì tách nhiều PR, mỗi PR vẫn chạy được.
- Không merge PR của chính mình; không bỏ qua CI.

## Phương pháp thiết kế

1. **Bắt đầu từ đặc tả:** mỗi task ghi rõ mã chức năng (G01, U05…) và quy tắc QT liên quan. Khi thấy đặc tả mâu thuẫn hoặc thiếu thì mở issue nhãn `type:docs`, chưa tự ý quyết.
2. **Hợp đồng API trước (API-first):** viết lược đồ Zod và endpoint trước, sinh OpenAPI, cho người làm giao diện review, rồi mới cài đặt. Giao diện có thể làm song song với dữ liệu giả theo hợp đồng.
3. **Quy tắc nghiệp vụ nằm trong `packages/core`:** logic như QT3 (liên trường), QT5 (định danh song phương), QT9 (COI) viết thành hàm thuần, không phụ thuộc Next.js hay Prisma. Nhờ vậy test nhanh và dùng chung được cho Web, Realtime, Worker.
4. **Máy trạng thái cho vòng đời:** cuộc thi, bài nộp, kết quả, Phiên ghép đội và kênh trao đổi đều có máy trạng thái tường minh (T-09); không cập nhật trạng thái tùy ý.
5. **Giao diện:** mobile-first cho màn hình của sinh viên, desktop-first cho Cổng BTC và Giám khảo. Mọi màn hình xuất phát từ wireframe (T-13) và component của design system (T-14).
6. **Ghi quyết định (ADR):** mọi lựa chọn có tradeoff (thư viện, cách lưu trữ, cách ghép phòng…) ghi một mục ngắn trong [06 · Tradeoff](06-tradeoff.md): bối cảnh, phương án, lựa chọn, hệ quả.

## Chiến lược kiểm thử

| Tầng | Công cụ | Phạm vi | Ai viết |
|---|---|---|---|
| Đơn vị | Vitest | Hàm trong `packages/core`: QT1–QT12, thuật toán ghép phòng, chuẩn hóa mã mời, kiểm tra SSRF | Chủ task |
| Tích hợp | Vitest + PostgreSQL/Redis trong container | API Route Handler, giao dịch, Outbox, quyền truy cập | Chủ task |
| Đầu-cuối | Playwright | Luồng Thí điểm: đăng nhập → lập đội → nộp bài → chấm → công bố; Phiên ghép đội (đồng hồ giả lập); Bảng tin | Chủ mảng, TV5 tổng hợp |
| Tiếp cận | axe + kiểm tra thủ công bằng bàn phím và trình đọc màn hình | Các luồng của sinh viên và Giám khảo | TV5 |
| Tải | k6 | 1.000 kết nối WebSocket vào phiên thử | TV1, TV4 |

Mục tiêu: mỗi QT có ít nhất 1 ca hợp lệ và 1 ca vi phạm (ma trận ở T-71). Không chạy E2E với dịch vụ OAuth thật, mà dùng đăng nhập giả lập ở chế độ phát triển.

## Ước lượng và theo dõi

- Ước lượng bằng **giờ**, ghi trong `plan.json` và trường *Ước lượng (giờ)* trên GitHub Project. Ước lượng đã tính tới việc dùng AI hỗ trợ.
- Mỗi task **≤ 4 giờ** (script `validate` báo lỗi nếu vượt); task lớn hơn phải tách nhỏ.
- Cuối mỗi tuần, so ước lượng với thực tế trong buổi retro. Nếu cả nhóm lệch hơn 30% thì chỉnh `sprints[].capacityHours` của các tuần sau.

## Khi bị trễ

1. Báo trong cập nhật hằng ngày ngay khi thấy có thể trễ hơn 1 ngày.
2. Ưu tiên cứu task trên **đường găng** (xem [01 · Milestone](01-milestones.md#đường-găng-critical-path)).
3. Cắt phạm vi theo thứ tự: chức năng v1.0 → phần trau chuốt giao diện → chức năng Thí điểm không nằm trên đường găng. **Không cắt** test của QT và các yêu cầu bảo mật.
4. Mọi thay đổi phạm vi được ghi bằng PR sửa `plan.json`, có TV1 duyệt.
