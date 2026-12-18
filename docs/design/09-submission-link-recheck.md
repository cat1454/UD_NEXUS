# T-088 · Kiểm tra lại liên kết trước khi chấm

## T-060 · Kích hoạt và mở chấm

- Sau khi cổng nộp đã đóng, trong transaction chuẩn bị chấm gọi `enqueueSubmissionLinkRecheck(tx, submissionId, submittedVersionNo, correlationId?)` từ `apps/web/lib/submissions/link-recheck.ts` cho từng bài `SUBMITTED`. Sự kiện `SUBMISSION_LINK_RECHECK` có khóa theo bài và phiên bản. Worker bỏ qua phiên bản đã được thay thế hoặc đã kiểm tra.
- Khi chuyển sang `JUDGING`, khóa bài theo quy ước dùng chung và kiểm tra điều kiện QT9. Chỉ đưa bài vào chấm khi `officialLinkCheck.version === submittedVersionNo` và mọi liên kết đạt, hoặc khi hạn sửa đã qua và Worker đã ghi `officialLinkCheck.expiredAt`. Trường hợp hết hạn dùng tệp và các liên kết còn `PUBLIC_OK` trong bản chính thức cùng phiên bản. Trạng thái `UNDER_REVIEW` do bước chuyển sang chấm ghi.
- Nếu sự kiện kiểm tra kết thúc `FAILED`, vòng chưa có kết quả cho phiên bản đó. Vận hành cần xử lý lỗi Outbox trước khi cho chấm. Ghi lại cùng khóa giữ nguyên sự kiện theo hợp đồng T-032.

## T-074 · Hiển thị và sửa

- API-28 giữ dữ liệu nháp trong `fields` và `links`. Khi đang được sửa, `linkFixLinks` liệt kê URL chính thức lỗi cùng `linkId`, `fieldKey`, trạng thái và lý do kiểm tra. Dùng các ID này cho API-36, kể cả khi bản nháp đã sửa hoặc xóa trường tương ứng.
- Gửi `PUT /api/v1/submissions/{submissionId}/links/{linkId}` với cookie phiên, `X-CSRF-Token` và body `{"url":"https://…"}`. Trưởng nhóm được sửa đến đúng mốc `linkFixDeadline` theo giờ máy chủ. Nếu còn liên kết lỗi, API giữ nguyên hạn và trạng thái `LINK_FIX_REQUIRED`. Khi sửa xong, API trả `SUBMITTED` và hạn `null`. Sau mỗi lần sửa, lần đọc tiếp theo của API-28 phản ánh phạm vi còn lại.
- Mỗi URL được kiểm tra với T-057 trước khi tạo phiên bản. Các lỗi nghiệp vụ gồm `NOT_TEAM_LEADER`, `CONFLICT`, `LINK_FIX_WINDOW_CLOSED`, `LINK_NOT_PUBLIC` và `LINK_DOMAIN_NOT_ALLOWED`. Tải lại API-28 khi gặp xung đột. API-32 liệt kê các bản `LINK_FIX`.

## T-090 · Kịch bản E2E

1. Tạo đội hợp lệ và nộp qua API-34/API-35. Sau khi nộp, lưu bản nháp khác để xác minh việc quét dùng bản chính thức.
2. Kích hoạt sự kiện qua hợp đồng T-060. Trong môi trường test, giả lập kết quả xác minh URL của T-057 và chạy Outbox. Kiểm tra có đúng một thông báo trong ứng dụng cho mỗi thành viên và hạn bằng `notifications.created_at + 24h`.
3. Sửa một URL lỗi bằng API-36. Đọc API-28/API-32 và xác nhận phiên bản `LINK_FIX`, manifest cũ và tệp còn nguyên. Thử liên kết công khai sẵn, tài khoản ngoài đội, thành viên thường và yêu cầu đồng thời.
4. Với một URL vẫn lỗi, cho đồng hồ kiểm thử qua hạn, chạy Outbox và xác minh `SUBMISSION_LINK_FIX_EXPIRED`. Chấm trên phần còn truy cập được sau bước mở chấm của T-060.
