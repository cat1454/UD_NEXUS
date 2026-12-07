# Nghiên cứu khoa học và Lab-to-Market

Đề tài nghiên cứu có vòng đời độc lập với cuộc thi. Hai luồng dùng chung tài khoản, hồ sơ năng lực và tìm cộng sự. Chuyển tiếp tạo bản nháp, giữ liên kết nguồn và kiểm tra quyền độc lập.

| Nội dung | Nguồn hiện hành |
|---|---|
| Chức năng R01–R10 và tiêu chí nghiệm thu | [Đặc tả đề tài](../../UD_NEXUS_Dac-ta-de-tai.xlsx) |
| QT13–QT17 và vòng đời đề tài | [Phân tích yêu cầu](01-phan-tich-yeu-cau.md) |
| API-135–149, API-155–157 | [Tài liệu API](02-tai-lieu-api.md) |
| Sáu bảng NCKH và thay đổi tương thích với đội thi cũ | [Thiết kế CSDL](03-thiet-ke-csdl.md) và [quy ước](data/CONTRACT.md) |
| 6 màn hình UI (`SC-42–SC-47`) và 2 luồng (`UF-12–UF-13`) | [Thiết kế UI](05-thiet-ke-ui.md) |
| 16 task dự kiến và tải theo tuần | [Kế hoạch](../project/02-tasks.md) |

16 task phân hệ NCKH & Lab-to-Market đã được cấp mã chính thức `T-151` đến `T-166` (khớp 1-1 với GitHub Issues `#151`–`#166` trên Project #3).

---

## Ma trận phân quyền và điều kiện biên NCKH (`T-151`)

### 1. Quyền thao tác theo vai trò và trạng thái (`QT13–QT17`)

| Endpoint | Chủ nhiệm (`lead_id`) | Cộng sự (`ACCEPTED`) | Người được mời (`PENDING`) | GVHD (`advisor_id`) | Cán bộ đơn vị (`unit_id`) | Người ngoài |
|---|---|---|---|---|---|---|
| `API-135` Tạo đề tài | Tạo `DRAFT` (yêu cầu `ACTIVE` + định danh trường `QT1`) | — | — | — | — | `403 STUDENT_IDENTITY_REQUIRED` nếu chưa định danh |
| `API-136` Sửa thuyết minh | Chỉ khi `DRAFT` (`409` nếu khác `DRAFT`) | `404` | `404` | `404` | `404` | `404` |
| `API-148` Tìm ứng viên | Chỉ khi `DRAFT`; trả `{userId, displayName, universityId}` (SV `ACTIVE` + định danh trường + sẵn sàng ghép đội) | `404` | `404` | `404` | `404` | `404` |
| `API-137` Mời cộng sự | Chỉ khi `DRAFT` (`409` nếu trùng lời mời) | `404` | `404` | `404` | `404` | `404` |
| `API-149` / `API-138` Xem & trả lời lời mời | — | — | Xem lời mời `PENDING` của chính mình và `ACCEPTED`/`DECLINED` khi đề tài còn `DRAFT` (`409 CONFLICT` nếu đề tài đã rời `DRAFT`; không đọc toàn hồ sơ trước khi `ACCEPTED`) | `404` | `404` | `404` |
| `API-139` Gửi thuyết minh | `DRAFT → AWAITING_ADVISOR` (bắt buộc đủ 5 trường văn bản + `advisor_id` + `unit_id`) | `404` | `404` | `404` | `404` | `404` |
| `API-140` GVHD xác nhận/trả | `404` | `404` | `404` | Đúng `advisor_id` khi `AWAITING_ADVISOR` (`→ AWAITING_UNIT` hoặc trả `DRAFT` kèm lý do) | `404` | `404` |
| `API-141` Đơn vị duyệt/trả | `404` | `404` | `404` | `404` | Cán bộ đúng `unit_id` khi `AWAITING_UNIT` (`→ ACTIVE` hoặc trả `DRAFT` kèm lý do) | `404` |
| `API-142` Nộp báo cáo tổng kết | Chỉ khi `ACTIVE` (`→ AWAITING_ACCEPTANCE`, lưu tệp vùng riêng) | `404` | `404` | `404` | `404` | `404` |
| `API-155` Xem/tải tệp báo cáo tổng kết | Xem/tải tệp hồ sơ mình chủ nhiệm | Xem/tải tệp hồ sơ đã `ACCEPTED` | `404` | Xem/tải tệp hồ sơ mình hướng dẫn | Xem/tải tệp hồ sơ thuộc `unit_id` của mình | `404` (cô lập `QT16`) |
| `API-156` / `API-157` Tra cứu đơn vị & GVHD | Tra cứu đơn vị `APPROVED` & GVHD (`STAFF` + `ACTIVE`) khi lập thuyết minh (không lộ email/PII) | Tra cứu theo người dùng đã đăng nhập | Tra cứu theo người dùng đã đăng nhập | Tra cứu theo người dùng đã đăng nhập | Tra cứu theo người dùng đã đăng nhập | `401` nếu chưa đăng nhập |
| `API-143` Ghi kết luận nghiệm thu | `404` | `404` | `404` | `404` | Cán bộ đúng `unit_id` khi `AWAITING_ACCEPTANCE` (`PASS`/`FAIL` + nhận xét `→ CLOSED`) | `404` |
| `API-144` / `API-145` Tra cứu danh sách & chi tiết | Xem đầy đủ hồ sơ mình chủ nhiệm | Xem hồ sơ đã `ACCEPTED` | Không xem chi tiết hồ sơ trước khi `ACCEPTED` | Xem hồ sơ mình hướng dẫn | Xem hồ sơ thuộc `unit_id` của mình | `404` |
| `API-146` Chuyển NCKH → Dự án thi | Chỉ khi `CLOSED` **và** `outcome = PASS`, cuộc thi đang `PUBLISHED`; tạo đội `RECRUITING`, `source = RESEARCH` (`200` nếu đã tồn tại — `QT17`) | `404` | `404` | `404` | `404` | `404` |
| `API-147` Chuyển Đội thi → NCKH | *(Trưởng nhóm đội thi `RECRUITING`/`ELIGIBLE`; thành viên thường trong đội nhận `403 NOT_TEAM_LEADER`; chặn `WITHDRAWN` → `409`; bắt buộc `projectSummary` nếu đội cũ đang `NULL`; `200` nếu đã tồn tại — `QT17`)* | — | — | — | — | `404` |

### 2. Ràng buộc đồng thời & cô lập quyền (`QT16`, `QT17`)
- **Cô lập nguồn–đích (`QT16`):** chỉ sao chép `title` và `summary` tại thời điểm tạo bản nháp đích. Thành viên đích phải mời lại; tệp báo cáo, điểm chấm, nhận xét và liên kết tới hồ sơ nguồn luôn kiểm quyền độc lập theo từng hồ sơ.
- **Chống tạo trùng đồng thời (`QT17`):** `TO_COMPETITION` dùng partial unique index `UNIQUE(project_id, competition_id) WHERE direction = 'TO_COMPETITION'`; `TO_RESEARCH` dùng `UNIQUE(team_id) WHERE direction = 'TO_RESEARCH'`. Khi 2 request song song đụng khóa duy nhất, transaction thua rollback toàn bộ bản nháp vừa tạo rồi đọc trả về hồ sơ thắng (`200`) sau khi kiểm lại quyền người gọi.
- **Chống duyệt trùng trạng thái (`QT14`, `QT15`):** `API-140`, `API-141`, `API-143` khóa dòng `research_projects` (`SELECT ... FOR UPDATE`) và kiểm `status` hiện tại trong cùng giao dịch với việc ghi `research_decisions` / `research_acceptances`; yêu cầu thứ hai đến sau nhận `409 CONFLICT`.
