# Quy định làm việc của nhóm UD_NEXUS

Áp dụng từ trước Milestone 1 cho cả năm thành viên. Nhóm dùng [Project #3](https://github.com/users/cat1454/projects/3) để nhận việc và theo dõi tiến độ.

## Trước khi viết code

1. Đọc đặc tả ở [README](README.md). Mở issue được giao, kiểm tra tiêu chí hoàn thành, người phụ trách, nhãn, hạn và các việc phụ thuộc. Báo nhóm nếu còn vướng.
   Với mỗi task trong `depends` của `docs/project/plan.json`, issue đang nhận phải có liên kết **Blocked by** tới issue làm trước. Khi thay đổi thứ tự công việc, đồng bộ dòng **Phụ thuộc** trong mô tả và mục **Relationships** trên GitHub. Ví dụ, #23 bị chặn bởi #16 và #54.
2. Chuyển thẻ từ **Ready** sang **In progress** khi bắt đầu. Mỗi người giữ tối đa hai việc đang làm.
3. Cập nhật nhánh tích hợp rồi tạo nhánh riêng. Đặt tên theo mẫu `<loại>/<số-task>-<mô-tả-tiếng-Anh>`. Dùng phần số của task trùng số issue (T-021 và #21 dùng `21`). Chọn `feature`, `fix`, `hotfix`, `chore` hoặc `docs`. Viết mô tả bằng tiếng Anh chữ thường, tách từ bằng dấu gạch ngang. Ưu tiên động từ và đối tượng cụ thể, ví dụ `create-team-invite-code`. CI đối chiếu số nhánh với issue và mã task trong body. Reviewer kiểm tra mô tả tiếng Anh có đúng việc đang làm.

```bash
git switch develop
git pull --ff-only origin develop
git switch -c feature/21-create-team-invite-code
```

## Dùng AI cho một task

Mở đúng nhánh của issue rồi đưa cho AI mã task, tiêu chí hoàn thành và đường dẫn đến đặc tả liên quan. Có thể dán mẫu sau và thay phần trong ngoặc vuông:

> Đọc AGENTS.md và CONTRIBUTING.md. Mình đang làm [T-xxx], issue [link]. Kết quả cần đạt là [tiêu chí]. Hãy đọc phần liên quan trong repo, chỉ ra điểm cần làm rõ rồi thực hiện trong phạm vi issue. Chạy các bước kiểm tra phù hợp. Khi xong, liệt kê file đã sửa, lệnh đã chạy, kết quả thực tế và phần cần mình kiểm tra tay. Để mình xem diff trước khi commit hoặc push.

Người nhận task đọc lại diff, tự chạy luồng chính và chụp kết quả thật cho PR. Nếu AI đưa ra hành vi khác đặc tả, ghi câu hỏi vào issue để nhóm thống nhất. Người mở PR chịu trách nhiệm giải thích thay đổi khi review.

## Mở pull request

Mỗi PR giải quyết một issue. Chạy thử theo tiêu chí của issue, commit, push nhánh và mở PR vào `develop`. Nhánh `main` lưu bản nền và các mốc đã duyệt. Các đợt phát hành đi qua PR từ `develop` vào `main`.

Điền [mẫu PR](.github/pull_request_template.md). Ghi số issue ở dòng `Closes #21`, mã task ở dòng `**Task:** T-021`, tóm tắt thay đổi và các bước kiểm tra để người khác làm lại được. Kéo ít nhất một **ảnh kết quả thực tế** vào mục ảnh minh chứng. Với tài liệu có thể chụp bản xem trước, với backend có thể chụp kết quả test hoặc Swagger. Kiểm tra ảnh ở Preview, tích những mục đã hoàn thành và chuyển thẻ sang **In review**.

Sửa tiêu đề hay mô tả PR chỉ chạy lại kiểm tra mẫu PR, không chạy lại CI mã nguồn (`build-test`, `db-migrate`, `compose-smoke`). Nếu mở PR vào nhánh khác rồi đổi đích sang `develop` mà không có commit mới, CI mã nguồn chưa chạy: merge `develop` vào nhánh hoặc đẩy một commit rỗng (`git commit --allow-empty -m "ci: chạy lại CI sau khi đổi nhánh đích"`).

CI bỏ các bước nặng khi PR không cần tới chúng: PR chỉ sửa tài liệu chỉ chạy Prettier, PR không đụng Docker hay phụ thuộc thì `compose-smoke` không build image. Check vẫn hiện xanh; xem dòng thông báo trong log của bước "Phạm vi thay đổi" để biết bước nào đã được bỏ. Danh sách tệp nằm trong `scripts/ci/change-scope.mjs`.

## Ai duyệt PR?

Mọi PR tự gắn Tuyền (`@lacachua`) và Ngọc (`@hmngoc476`) review. Phú (`@cat1454`) là Trưởng nhóm, giữ quyền chốt merge.

| Tác giả | Ai được gắn review | Điều kiện merge |
|---|---|---|
| Thư, Đạt, Tuyền hoặc Ngọc | Tuyền, Ngọc (trừ chính tác giả) và Phú | Phú approve trên commit mới nhất. Approve của Phú ghi đè yêu cầu sửa của Tuyền hoặc Ngọc |
| Phú | Tuyền và Ngọc | Chỉ cần CI đạt. Góp ý của Tuyền, Ngọc không chặn merge, Phú tự quyết định sửa |

Chỉ tính review từ Phú, Tuyền và Ngọc. Người review đọc issue, kiểm tra thay đổi và chạy lại các bước trong PR. Nếu cần sửa, chọn **Request changes** và ghi rõ yêu cầu. Tác giả push bản sửa lên cùng nhánh để review lại.

## Khi hoàn thành

Merge sau khi đủ approve và các kiểm tra bắt buộc đều đạt. Kiểm tra trạng thái issue và chuyển thẻ sang **Done** sau khi đạt tiêu chí hoàn thành. Báo tiến độ trong nhóm kèm mã task khi cần hỗ trợ.
