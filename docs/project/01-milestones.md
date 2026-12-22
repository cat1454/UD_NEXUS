# 01 · Milestone và lộ trình đến demo 09/01/2027

Dự án chạy tốc độ cao trong **6 tuần** (03/12/2026 → 09/01/2027), làm việc với AI hỗ trợ và có người duyệt ở mọi bước (human in the loop). Mỗi task ≤ 4 giờ; tổng kế hoạch 641,0 giờ (gồm 54 giờ NCKH & Lab-to-Market) cho 5 người trên tổng sức chứa 735 giờ, phần còn lại dành cho review, sửa lỗi và xử lý phát sinh.

Milestone là **gói kết quả bàn giao được**, còn tuần là **khung thời gian**. Milestone 3 bắt đầu song song từ tuần 1 vì Phiên ghép đội là phần rủi ro nhất.

```mermaid
timeline
    title Lộ trình đến demo 09/01/2027
    Tuần 0 (03–07/12) : Milestone 1 Thiết kế : Rà soát sheet thiết kế, wireframe, tạo issue
    Tuần 1 (08–14/12) : Milestone 2 nền tảng : Monorepo, CI, đăng nhập OIDC, schema : Milestone 3 bắt đầu Phiên ghép đội
    Tuần 2 (15–21/12) : Milestone 2 MVP xong : Lập đội, nộp bài, chấm điểm, công bố
    Tuần 3 (22–28/12) : Milestone 3 : Phòng thảo luận, kiểm duyệt, Bảng tin, cố vấn, tải tệp
    Tuần 4 (29/12–04/01) : Milestone 3 xong : Kiểm thử tải, bảo mật, production
    Tuần 5 (05–09/01) : Milestone 4 Ổn định : Kiểm thử chấp nhận, diễn tập, demo 09/01
```

## Tổng quan

| Milestone | Tuần | Hạn | Kết quả chính |
|---|---|---|---|
| **Milestone 1 · Thiết kế** | W0 | 07/12/2026 | Sheet thiết kế 6 tab đã rà soát ([docs/design](../design/README.md)), wireframe, design system, board và issue trên GitHub |
| **Milestone 2 · MVP** | W1–W2 | 21/12/2026 | Đăng nhập OIDC, cổng cuộc thi, đơn vị tổ chức, lập đội, soạn và nộp bài, chấm điểm, công bố hai lớp — chạy trên staging |
| **Milestone 3 · Mở rộng & Realtime** | W1–W4 | 04/01/2027 | Phiên ghép đội 2 kiểu phòng, kiểm duyệt, Bảng tin và kênh kết nối, cố vấn, tải tệp, chứng nhận, Excel, thống kê, thông báo đa kênh, vòng đời đề tài NCKH & chuyển tiếp Lab-to-Market, production |
| **Milestone 4 · Ổn định & Demo** | W5 | 09/01/2027 | Đóng băng tính năng, kiểm thử chấp nhận, diễn tập, demo |

Danh sách task chi tiết, tải công việc từng người theo tuần: [02 · Danh sách task](02-tasks.md).

## Cổng kiểm soát

Mỗi milestone chỉ được đóng trên GitHub khi đạt **toàn bộ** điều kiện dưới đây. TV1 xác nhận ở buổi review cuối tuần.

### Milestone 1 · Thiết kế
- Sheet thiết kế đủ 6 tab, cả nhóm đã rà soát và chốt phạm vi; các mục "Chờ xác nhận" đã có đầu mối xác nhận và hạn chốt.
- Toàn bộ issue đã có trên GitHub Project ở cột Backlog; cột Link issue trong sheet đã điền.

### Milestone 2 · MVP
- E2E chạy trong CI: đăng nhập → lập đội → soạn hồ sơ → nộp bài → chấm điểm → công bố.
- Staging tự cập nhật từ `develop`.
- Có test cho QT1, QT2, QT3, QT7, QT8, QT9, QT10 gồm ca hợp lệ và ca vi phạm.

### Milestone 3 · Mở rộng & Realtime
- Báo cáo kiểm thử tải: 1.000 kết nối WebSocket, p95 độ trễ tin nhắn < 500 ms.
- Đủ 65 chức năng trong đặc tả (gồm NCKH & Lab-to-Market; kênh Zalo OA/ZNS là tùy chọn); mỗi quy tắc `QT1–QT17` có ca hợp lệ và ca vi phạm.
- Rà soát bảo mật không còn mục CRITICAL/HIGH; đã diễn tập khôi phục từ bản sao lưu; production chạy kèm runbook.

### Milestone 4 · Ổn định & Demo
- Bản `v1.0.0` chạy trên production; biên bản kiểm thử chấp nhận theo mục 7 của đặc tả.
- Đã diễn tập phiên thử với ít nhất 20 người và chạy trọn kịch bản demo một lần.

## Đường găng (critical path)

Chuỗi phụ thuộc dài nhất, quyết định demo có kịp hay không:

```
T-008 monorepo → T-009 Docker Compose → T-011 schema tài khoản → T-013 đăng nhập OIDC → T-015 phiên
→ T-067 đăng ký Phiên ghép đội → T-068 Worker ghép phòng → T-070 phòng realtime → T-071 bảo lưu và câu hỏi gợi mở
→ T-098 lựa chọn cuối phiên → T-116 E2E Phiên ghép đội → T-131 phát hành v1.0.0 → T-135 diễn tập → demo 09/01
```

Task trên đường găng được review trong ngày. Nếu một task trên đường găng trễ quá 1 ngày, TV1 họp nhanh để cắt phạm vi hoặc chuyển người hỗ trợ (xem [04 · Phương pháp](04-phuong-phap.md#khi-bị-trễ)).
