# Quy định làm việc của nhóm UD_NEXUS

Áp dụng từ trước Milestone 1 cho cả năm thành viên. Nhóm dùng [Project #3](https://github.com/users/cat1454/projects/3) để nhận việc và theo dõi tiến độ.

## Trước khi viết code

1. Đọc đặc tả ở [README](README.md). Mở issue được giao, kiểm tra tiêu chí hoàn thành, người phụ trách, nhãn, hạn và các việc phụ thuộc. Báo nhóm nếu còn vướng.
2. Chuyển thẻ từ **Ready** sang **In progress** khi bắt đầu. Mỗi người giữ tối đa hai việc đang làm.
3. Cập nhật nhánh tích hợp rồi tạo nhánh riêng. Thay số issue và tên nhánh trong ví dụ bằng thông tin thật.

```bash
git switch develop
git pull --ff-only origin develop
git switch -c feature/21-tao-doi-ma-moi
```

## Mở pull request

Mỗi PR giải quyết một issue. Chạy thử theo tiêu chí của issue, commit, push nhánh và mở PR vào `develop`. Nhánh `main` lưu bản nền và các mốc đã duyệt. Các đợt phát hành đi qua PR từ `develop` vào `main`.

Điền [mẫu PR](.github/pull_request_template.md). Ghi số issue ở dòng `Closes #21`, mã task ở dòng `**Task:** T-021`, tóm tắt thay đổi và các bước kiểm tra để người khác làm lại được. Kéo ít nhất một **ảnh kết quả thực tế** vào mục ảnh minh chứng. Với tài liệu có thể chụp bản xem trước, với backend có thể chụp kết quả test hoặc Swagger. Kiểm tra ảnh ở Preview, tích những mục đã hoàn thành và chuyển thẻ sang **In review**.

## Ai duyệt PR?

| Tác giả | Người phải approve |
|---|---|
| Thư hoặc Ngọc | Tuyền review chéo và Phú duyệt chốt |
| Đạt hoặc Tuyền | Ngọc review chéo và Phú duyệt chốt |
| Phú | Tuyền hoặc Ngọc |

Chỉ tính approve từ Phú (`@cat1454`), Tuyền (`@lacachua`) và Ngọc (`@hmngoc476`). Người review đọc issue, kiểm tra thay đổi và chạy lại các bước trong PR. Nếu cần sửa, chọn **Request changes** và ghi rõ yêu cầu. Tác giả push bản sửa lên cùng nhánh để review lại.

## Khi hoàn thành

Merge sau khi đủ approve và các kiểm tra bắt buộc đều đạt. Kiểm tra trạng thái issue và chuyển thẻ sang **Done** sau khi đạt tiêu chí hoàn thành. Báo tiến độ trong nhóm kèm mã task khi cần hỗ trợ.
