# Tích hợp tệp dự thi · T-083, T-084 và T-089

## T-089 · Biểu mẫu và checklist

- Gửi đúng một trường `file` trong `FormData` đến API-37 cùng cookie phiên và `X-CSRF-Token`. Trình duyệt tự đặt `Content-Type` và boundary. API chỉ nhận PDF, từ chối tệp mã hóa hoặc có nội dung chạy được (T-532, ADR-53). Mặc định tối đa 20 MiB mỗi tệp, tối đa 5 tệp mỗi hồ sơ.
- API-37 trả `201 { fileId, scanStatus: "CLEAN" }`. Đọc `files[]` của API-28 để cập nhật tên, loại, kích thước và trạng thái `PENDING | CLEAN | INFECTED`. Dùng trạng thái `FILES_CLEAN` của API-34 cho checklist. Yêu cầu nộp chính thức vẫn qua API-35.
- API-38 GET trả luồng attachment với `Content-Disposition`, `X-Content-Type-Options: nosniff` và `Cache-Control: private, no-store`. Chỉ hiển thị nút tải tệp `CLEAN`. API trả 404 cho tệp không tồn tại, ngoài phạm vi, chưa `CLEAN` hoặc object đã biến mất khỏi kho.
- API-38 DELETE cần `X-CSRF-Token`, trả 204 khi bản ghi và object đã được xóa. Làm mới API-28 sau thao tác. Khi kho lỗi sau khi bản ghi đã bị xóa, API có thể trả lỗi và Worker sẽ tiếp tục dọn object từ Outbox. Tệp đã nằm trong một lần nộp chính thức chỉ được ghi `removed_at`: rời khỏi hồ sơ và lần nộp sau, còn lần nộp cũ vẫn tải được (T-117). Mỗi hồ sơ lưu tối đa 30 tệp, tính cả tệp đã bỏ. Các lỗi nhập liệu gồm `INVALID_FILE_TYPE`, `FILE_TOO_LARGE` và `VALIDATION_ERROR`. Xử lý lỗi trạng thái hồ sơ và hạn nộp theo `errorCode`/ `hint` của API.

## T-084 · Worker quét an toàn

Từ T-532, Web kiểm PDF ngay khi nhận nên tệp mới vào thẳng `CLEAN`. Phần dưới chỉ còn áp dụng cho tệp `PENDING` tải lên trước đó.

- `submission_files` lưu `id`, `submission_id`, `storage_key`, MIME đã kiểm, tên hiển thị, kích thước, SHA-256 và `scan_status`. Dùng adapter `@ud-nexus/object-storage` với cấu hình bucket riêng tư giống Web để đọc bằng `storage_key`.
- T-084 bổ sung sự kiện quét vào cùng transaction ghi `SubmissionFile` của API-37 và định nghĩa payload, khóa chống trùng, Consumer. T-083 để tệp ở `PENDING` cho đến khi Worker quét cập nhật kết quả. Worker nên tra bản ghi theo `fileId` cùng `submissionId`, xác minh `storageKey`/SHA-256 và chỉ cập nhật có điều kiện từ `PENDING` cho đúng bản ghi. Nếu tệp đã bị xóa giữa lúc quét, job có thể kết thúc khi xác nhận không còn bản ghi. GET tiếp tục yêu cầu `CLEAN`. Khi bật T-084, rà các bản ghi `PENDING` đã có từ trước và đưa vào cùng luồng quét.
- `SUBMISSION_FILE_CLEANUP` là sự kiện dọn object của T-083, payload `{ storageKey }`, `aggregateId` là ID hồ sơ. Worker kiểm lại bản ghi theo key dưới khóa hồ sơ và xóa idempotent khi không còn bản ghi. Worker dùng cơ chế lease và retry hiện tại của Outbox. Khi retry cạn, theo dõi sự kiện `FAILED` và khôi phục theo quy trình vận hành trước khi đổi endpoint hoặc bucket.

## Quyền Cố vấn (J05)

Khi T-093/T-094 bổ sung `mentor_slots` và `mentor_bookings`, kiểm lời mời `MENTOR` còn `ACCEPTED` của người gọi ở cuộc thi (D21), `mentorId` của slot, `teamId`, `competitionId` và `roundId` của booking cùng trạng thái `BOOKED` hoặc `DONE`. Quyền này mở GET tệp `CLEAN` thuộc hồ sơ tương ứng. Base của T-083 chưa có hai bảng, nên tài khoản chỉ có vai trò Cố vấn hiện nhận 404.
