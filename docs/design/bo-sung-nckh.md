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

Đối chiếu `QT13`–`QT17` với chủ thể và trạng thái, máy trạng thái, ma trận phân quyền cho từng endpoint NCKH, 18 ca kiểm thử bắt buộc và các câu hỏi còn mở nằm ở [07 · Hợp đồng phân quyền NCKH](07-hop-dong-phan-quyen-nckh.md). `build_sheet.py --check` báo lỗi nếu ma trận thiếu endpoint gắn chức năng `R01`–`R10`.
