# T-430 · Phân quyền toàn hệ thống và cây đơn vị

Tài liệu chốt cho `T-430`, là chuẩn để làm và kiểm thử `T-431`–`T-439`.

- **Chức năng, quy tắc:** `N14`, `B10`, `A01`; `QT2`, `QT9`, `QT10`.
- **Quyết định:** [ADR-44](../project/06-tradeoff.md); ADR-55 (TV1 chốt 24/12/2026) đổi cách cấp và duyệt đơn vị, có điều chỉnh `QT2`. Chỗ ghi *(ADR-55)* **chưa có trong mã**, xem mục 5 và 9. Quyền NCKH chi tiết: [07 · Hợp đồng phân quyền NCKH](07-hop-dong-phan-quyen-nckh.md).
- **Trạng thái hiện tại** đối chiếu với mã trên `develop` tại `54799da`, cộng ba sửa đổi đi cùng tài liệu này (mục 5). Khi lệch với `data/api.json`, JSON là nguồn đúng cho phần đang chạy; mỗi task cập nhật JSON khi đổi hành vi.

## 1. Đơn vị và vai trò là hai thứ khác nhau

- **Đơn vị** là tổ chức: Đoàn, Hội Sinh viên, Ban/Đơn vị tương đương, Liên chi Đoàn, Liên chi Hội, CLB/Đội/Nhóm.
- **Vai trò** là quyền của một người trong một phạm vi. Một người giữ được nhiều vai trò ở nhiều đơn vị và cuộc thi.
- Đăng nhập bằng tài khoản cá nhân. Email chung của đơn vị hoặc cuộc thi chỉ để liên hệ.

## 2. Cây đơn vị

| Quy tắc | Nội dung |
|---|---|
| Ba nhánh ngang cấp *(ADR-55)* | Đoàn, Hội Sinh viên và Ban/Đơn vị tương đương. Các nhánh không duyệt và không xem số liệu nội bộ của nhau |
| Đơn vị cấp ĐHĐN *(ADR-55)* | Quản trị ĐHĐN cấp, không tự đăng ký, có hiệu lực ngay. Ban/Đơn vị tương đương không có cấp dưới |
| Đơn vị tự đăng ký *(ADR-55)* | Từ cấp trường trở xuống; bắt buộc chọn cấp trên trực tiếp đã được duyệt |
| Một cấp trên trực tiếp | Mỗi đơn vị có tối đa một. Cây không có vòng lặp và không cố định số cấp |
| Liên chi Đoàn *(ADR-55)* | Thuộc Đoàn trường của trường mình. Không làm cấp trên |
| Liên chi Hội, CLB/Đội/Nhóm *(ADR-55)* | Thuộc Hội Sinh viên trường của trường mình. Không làm cấp trên |
| Khoa, Trường thành viên *(ADR-55)* | Không tự đăng ký nữa; đơn vị mới được cấp dưới dạng Ban/Đơn vị tương đương |
| Quản trị ĐHĐN | Vai trò quản lý hệ thống, nằm ngoài cây |

| Mức | Nhánh Đoàn | Nhánh Hội | Nhánh thứ ba |
|---|---|---|---|
| Cấp ĐHĐN, Quản trị cấp | Đoàn Thanh niên ĐHĐN | Hội Sinh viên ĐHĐN | Ban/Đơn vị tương đương |
| Cấp trường | Đoàn trường | Hội Sinh viên trường | – |
| Dưới cấp trường | Liên chi Đoàn | Liên chi Hội, CLB/Đội/Nhóm | – |

Ngoại lệ đang có: Đoàn Trường Y Dược thuộc Đoàn Cơ quan ĐHĐN, nên nhánh này sâu hơn bảng trên một mức.

Nguyên tắc: **duyệt một cấp, xem nhiều cấp, không sửa hộ.**

| Việc với đơn vị cấp dưới | Cấp trên trực tiếp | Cấp cao hơn | Quản trị ĐHĐN |
|---|---|---|---|
| Duyệt, từ chối, yêu cầu bổ sung hồ sơ | Chủ trì | Không | Không *(ADR-55)* |
| Xem cuộc thi, thống kê | Có | Có | Có |
| Duyệt từng cuộc thi | Không, chỉ nhận thông báo khi phát hành | Không | Không |
| Sửa cuộc thi, điểm, kết quả | Không | Không | Không |

Không ai duyệt đơn vị mà mình là đại diện hoặc thành viên.

**Tự duyệt sau 15 ngày *(ADR-55)*:** hồ sơ `PENDING` chờ quá 15 ngày kể từ lần gửi gần nhất thì hệ thống tự duyệt. Hồ sơ `NEEDS_INFO` không tính ngày; gửi lại thì tính lại từ đầu. Chủ trì cấp trên được nhắc một lần khi còn 3 ngày.

**Tạm dừng đơn vị *(ADR-55)*:** Quản trị ĐHĐN tạm dừng hoặc mở lại một đơn vị, bắt buộc có lý do. Đơn vị đang tạm dừng:

- Không tạo, không phát hành cuộc thi và không mời thành viên. Cuộc thi đã phát hành vẫn chạy để không ảnh hưởng thí sinh.
- Không duyệt cấp dưới và không được chọn làm cấp trên. Hồ sơ đang chờ đơn vị này không tự duyệt; khi mở lại thì tính lại 15 ngày.

**Để sau demo:** chuyển CLB sang đơn vị quản lý khác.

## 3. Vai trò: ai cấp, ai thu hồi

| Vai trò | Phạm vi | Ai cấp | Ai thu hồi | Lưu ở đâu |
|---|---|---|---|---|
| Khách | Công khai | – | – | Không có tài khoản |
| Sinh viên | Tài khoản cá nhân | Mặc định khi đăng nhập lần đầu | Quản trị ĐHĐN đổi vai trò | `users.system_role = STUDENT` |
| Giảng viên, cán bộ | Tài khoản cá nhân | Tự cấp một lần khi xác minh email có tên miền cán bộ; tên miền dùng chung hoặc tài khoản đã xác minh từ trước thì Quản trị ĐHĐN duyệt (ADR-57) | Quản trị ĐHĐN, khi không còn hướng dẫn đề tài chưa đóng | `users.system_role = STAFF` |
| Giảng viên hướng dẫn | Một đề tài NCKH; tối đa 2 đề tài cùng lúc (ADR-56) | Chủ nhiệm chọn, giảng viên đồng ý | Trả lại thuyết minh khi còn chờ xác nhận | `research_projects.advisor_id` |
| Quản trị ĐHĐN | Toàn hệ thống | Quản trị ĐHĐN khác *(T-434)* | Quản trị ĐHĐN khác *(T-434)* | `users.system_role = ADMIN` |
| Chủ trì đơn vị | Đơn vị và mọi cuộc thi của đơn vị | Người đăng ký đơn vị tự có; Chủ trì khác mời; Quản trị ĐHĐN mời Chủ trì đầu tiên của đơn vị được cấp *(ADR-55)* | Chủ trì khác; luôn còn ít nhất một | `organizer_members.role = LEAD` |
| Cộng tác viên đơn vị | Cuộc thi được giao | Chủ trì đơn vị | Chủ trì đơn vị | `organizer_members.role = COLLABORATOR` |
| Đơn vị cấp trên | Các đơn vị bên dưới | Đi theo vai trò Chủ trì, Cộng tác viên ở đơn vị cấp trên *(T-432)* | Như trên | Suy ra từ cây, không lưu riêng |
| Chủ trì cuộc thi | Một cuộc thi | Người tạo cuộc thi tự có; Chủ trì đơn vị chỉ định hoặc Chủ trì cuộc thi đổi vai trò, mời (`API-194`, `API-195`) | Chủ trì đơn vị hoặc Chủ trì cuộc thi (`API-196`); luôn còn ít nhất một | `competition_organizers.role = LEAD` |
| Cộng tác viên cuộc thi | Một cuộc thi | Chủ trì cuộc thi hoặc Chủ trì đơn vị (`API-194`, `API-195`) | Như trên | `competition_organizers.role = COLLABORATOR` |
| Trưởng Ban giám khảo | Một vòng thi | BTC chỉ định trong số giám khảo đủ điều kiện | BTC chỉ định lại | `rounds.chair_id` |
| Giám khảo | Một cuộc thi, chấm bài được phân công | BTC mời, người được mời nhận | BTC | `invitations` loại `JUDGE`, `ACCEPTED` |
| Cố vấn | Một cuộc thi, đội đã đặt lịch | BTC mời, người được mời nhận | BTC | `invitations` loại `MENTOR`, `ACCEPTED` |
| Trưởng nhóm | Một đội | Người tạo đội; Trưởng nhóm cũ chuyển giao | Chuyển giao hoặc rút đội | `team_members.role = LEADER` |
| Thành viên | Một đội | Trưởng nhóm, qua mã mời hoặc các luồng ghép đội | Tự rời hoặc Trưởng nhóm loại | `team_members.role = MEMBER` |

**Giảng viên không có sẵn quyền duyệt hay chấm.** `STAFF` chỉ cho phép được chọn làm giảng viên hướng dẫn. Muốn làm giám khảo, cố vấn hoặc BTC thì phải nhận lời mời của cuộc thi, đơn vị đó như mọi người khác. Giảng viên không tạo đội và không làm chủ nhiệm đề tài (ADR-17).

## 4. Ma trận quyền mục tiêu

Ký hiệu: **✓** được làm · **○** chỉ xem · **–** không được. "Chủ trì" gồm Chủ trì cuộc thi và Chủ trì đơn vị sở hữu cuộc thi.

| Việc | Quản trị ĐHĐN | Đơn vị cấp trên | Chủ trì | Cộng tác viên | Trưởng BGK | Giám khảo | Cố vấn |
|---|---|---|---|---|---|---|---|
| Quản lý tên miền, kiểm duyệt, nhật ký, vai trò hệ thống | ✓ | – | – | – | – | – | – |
| Cấp đơn vị cấp ĐHĐN và mời Chủ trì đầu tiên *(ADR-55)* | ✓ | – | – | – | – | – | – |
| Tạm dừng, mở lại đơn vị *(ADR-55)* | ✓ | – | – | – | – | – | – |
| Duyệt hồ sơ đơn vị trực thuộc *(ADR-55)* | – | Chủ trì của cấp trên trực tiếp | – | – | – | – | – |
| Tạo cuộc thi | – | – | Chủ trì đơn vị | – | – | – | – |
| Soạn, sửa cấu hình cuộc thi | – | ○ | ✓ | ✓ | – | – | – |
| Phát hành, lưu trữ, xóa bản nháp | – | – | ✓ | – | – | – | – |
| Mời, thu hồi người trong BTC cuộc thi | – | – | ✓ | – | – | – | – |
| Mời, rút giám khảo và cố vấn; phân công chấm | – | – | ✓ | ✓ | – | – | – |
| Gia hạn, nhắc hạn, rà soát bài | – | – | ✓ | ✓ | – | – | – |
| Chấm và khóa điểm bài được phân công | – | – | – | – | Khi cũng được phân công | ✓ | – |
| Mở khóa bảng điểm, có lý do | – | – | ✓ | ✓ | – | – | – |
| Lập kết quả dự thảo | – | – | ✓ | ✓ | – | – | – |
| Xác nhận hoặc trả lại dự thảo | – | – | – | – | ✓, khác người lập | – | – |
| Công bố, hẹn giờ công bố | – | – | ✓ | – | – | – | – |
| Mở khung giờ, ghi góp ý cho đội | – | – | – | – | – | – | ✓ |
| Xem thống kê | Toàn hệ thống | Các đơn vị bên dưới | Phạm vi của mình | Cuộc thi được giao | – | – | – |

| Việc của người dự thi | Trưởng nhóm | Thành viên | Sinh viên khác | Khách |
|---|---|---|---|---|
| Xem cuộc thi và kết quả công khai | ✓ | ✓ | ✓ | ✓ |
| Soạn bài | ✓ | ✓ | – | – |
| Nộp chính thức, rút đội, loại thành viên | ✓ | – | – | – |
| Xem điểm và nhận xét của đội | ✓ | ✓ | – | – |
| Tạo đội, vào đội khác khi chưa có đội trong cuộc thi | – | – | ✓ | – |

**Người trong BTC không làm giám khảo cho cuộc thi của mình.** BTC mở khóa được bảng điểm, lập dự thảo và chọn đội, nên không được vừa chấm vừa quyết định kết quả.

- Áp dụng cho Chủ trì đơn vị sở hữu cuộc thi và mọi người trong BTC của cuộc thi đó.
- Người cùng đơn vị nhưng không thuộc BTC của cuộc thi vẫn được mời chấm. Cộng tác viên được giao cuộc thi A chấm được cuộc thi B.
- Muốn chấm thì rời BTC của cuộc thi trước. Người đã được phân công chấm thì không thêm vào BTC của cuộc thi đó.

Quyền theo phạm vi không cộng dồn: là Quản trị ĐHĐN không tự có quyền BTC. Ai cần làm cả hai thì được cấp riêng vai trò BTC, và vẫn không được chấm điểm.

## 5. Chỗ lệch giữa mục tiêu và mã hiện tại

| # | Hiện tại | Mục tiêu | Xử lý ở |
|---|---|---|---|
| 1 | Đã chặn: đại diện hoặc thành viên của đơn vị duyệt hồ sơ đơn vị đó nhận 403 (`API-119`) | Giữ quy tắc này khi duyệt theo cấp | **Đã sửa**; T-432 giữ lại |
| 2 | Đã chặn: chỉ Chủ trì đơn vị hoặc Chủ trì cuộc thi công bố, hẹn giờ, hủy lịch (`API-104`). Người đặt lịch bị hạ xuống Cộng tác viên thì lịch bị hủy | Chủ trì đơn vị hoặc Chủ trì cuộc thi | **Đã sửa** ở T-437 |
| 3 | API cấu hình, vòng, đội, lời mời, phân công chấm, kết quả và xuất dữ liệu đều theo từng cuộc thi | Cộng tác viên theo từng cuộc thi | **Đã sửa** ở T-435, T-436, T-437 |
| 4 | Đã chặn: chỉ Chủ trì đơn vị tạo cuộc thi (`API-83`) | Chỉ Chủ trì đơn vị | **Đã sửa** |
| 5 | Vai trò `ADMIN`, `STAFF` chỉ được gán trong seed, chưa có API cấp hay thu hồi | Có API, nhật ký, không gỡ Quản trị cuối cùng | T-434 |
| 6 | Mọi hồ sơ đơn vị do Quản trị ĐHĐN duyệt. Đã chọn được cấp trên khi đăng ký (`API-77`, `API-197`) và Quản trị gắn lần đầu (`API-198`) | Duyệt theo cấp quản lý | **Đã sửa** ở T-431; T-432 thêm duyệt theo cấp (`API-199`, `API-200`) và mốc 7 ngày cho Quản trị (`API-119`); cấp trên xem được cuộc thi và thống kê từng cuộc thi của mọi đơn vị bên dưới (`API-82`, `API-164`, `API-108`) và số liệu gộp theo năm, đơn vị, trường (`API-201`, `API-202`) |
| 7 | Đã lưu được đơn vị cấp ĐHĐN (`university_id` trống) và loại Hội Sinh viên. Danh sách đơn vị trong seed vẫn là bản tạm, chờ đại diện Đoàn – Hội xác nhận | Lưu được đơn vị cấp ĐHĐN và Hội Sinh viên | **Đã sửa** ở T-431, trừ danh sách |
| 8 | Thống kê liên trường (`API-129`) chỉ Quản trị ĐHĐN xem | Đơn vị cấp trên xem phần bên dưới | T-427, T-432 |
| 9 | Đã chặn hai chiều: người trong BTC không nhận lời mời làm giám khảo và không được phân công; người đã được phân công chấm không vào BTC của cuộc thi đó, cũng không lên Chủ trì đơn vị khi cuộc thi chưa công bố kết quả | Chặn khi nhận lời mời, khi phân công, khi thêm người vào BTC và khi nâng lên Chủ trì đơn vị | **Đã sửa** ở T-437 |
| 10 | Đoàn, Hội cấp ĐHĐN tự đăng ký (`API-77`), Quản trị duyệt (`API-119`) | Quản trị cấp, có hiệu lực ngay | ADR-55, chưa có task |
| 11 | Có 5 loại đơn vị; CLB chọn Đoàn trường hoặc Hội trường; được bỏ trống cấp trên | Thêm Liên chi Đoàn, Liên chi Hội, Ban/Đơn vị tương đương; CLB chỉ chọn Hội trường; bắt buộc chọn cấp trên | ADR-55, chưa có task |
| 12 | Quá 7 ngày thì Quản trị duyệt thay (`API-119`) | Nhắc khi còn 3 ngày, quá 15 ngày thì hệ thống tự duyệt; Quản trị không duyệt | ADR-55, chưa có task |
| 13 | Không dừng được đơn vị đã duyệt | Quản trị tạm dừng, mở lại kèm lý do | ADR-55, chưa có task |

## 6. Ca kiểm thử bắt buộc

| Ca | Kết quả |
|---|---|
| Chủ trì Đoàn trường duyệt Liên chi Đoàn trực thuộc | Được |
| Đoàn ĐHĐN duyệt Liên chi Đoàn thuộc Đoàn trường | `403 FORBIDDEN` |
| Hội Sinh viên trường mở hồ sơ Liên chi Đoàn | `404 NOT_FOUND` |
| Người duyệt là đại diện hoặc thành viên của đơn vị đang duyệt | `403 FORBIDDEN` |
| *(ADR-55)* Hồ sơ chờ đúng 15 ngày và quá 15 ngày | Đúng 15 ngày vẫn `PENDING`; quá 15 ngày thành `APPROVED`, nhật ký ghi hệ thống thực hiện |
| *(ADR-55)* Hồ sơ `NEEDS_INFO` quá 15 ngày; hồ sơ gửi lại ở ngày 14 | Không tự duyệt; tính lại 15 ngày từ lần gửi lại |
| *(ADR-55)* Cấp trên từ chối cùng lúc job tự duyệt chạy | Chỉ một quyết định được ghi |
| *(ADR-55)* Job tự duyệt chạy lại hoặc chạy song song | Một nhật ký, một lượt thông báo |
| *(ADR-55)* Tự đăng ký Đoàn, Hội cấp ĐHĐN hoặc Ban/Đơn vị tương đương | `400 VALIDATION_ERROR` |
| *(ADR-55)* Đăng ký thiếu cấp trên; CLB chọn Đoàn trường; Liên chi Đoàn chọn Hội trường | `400 VALIDATION_ERROR` |
| *(ADR-55)* Chọn Ban/Đơn vị tương đương làm cấp trên | `400 VALIDATION_ERROR` |
| *(ADR-55)* Người không phải Quản trị ĐHĐN cấp đơn vị | `403 FORBIDDEN` |
| *(ADR-55)* Quản trị mời Chủ trì cho đơn vị đã có Chủ trì | `409 CONFLICT` |
| *(ADR-55)* Hồ sơ còn 3 ngày, job nhắc chạy nhiều lần | Chủ trì cấp trên nhận một lời nhắc cho mỗi lần gửi hồ sơ |
| *(ADR-55)* Đơn vị đang tạm dừng tạo, phát hành cuộc thi hoặc duyệt cấp dưới | `403 FORBIDDEN`; cuộc thi đã phát hành vẫn chạy |
| *(ADR-55)* Hồ sơ quá 15 ngày nhưng cấp trên đang tạm dừng | Không tự duyệt |
| *(ADR-55)* Tạm dừng thiếu lý do; người không phải Quản trị ĐHĐN tạm dừng | `400 VALIDATION_ERROR`; `403 FORBIDDEN` |
| Đơn vị cấp trên sửa cuộc thi hoặc công bố kết quả của đơn vị dưới | `403 FORBIDDEN` |
| Cộng tác viên cuộc thi A gọi API của cuộc thi B cùng đơn vị | `404 NOT_FOUND` |
| Cộng tác viên gọi công bố kết quả đúng cuộc thi của mình | `403 FORBIDDEN` |
| Gỡ Chủ trì cuối cùng, kể cả hai yêu cầu đồng thời | `409 CONFLICT` |
| Hai Quản trị ĐHĐN gỡ quyền của nhau cùng lúc | Một yêu cầu được, yêu cầu kia `403 FORBIDDEN`, còn đúng một Quản trị |
| Quản trị ĐHĐN tự đổi vai trò của mình | `403 FORBIDDEN` |
| Phân công chấm cho người trong BTC của cuộc thi | `409 COI_CONFLICT` |

Ngoài phạm vi trả `404` để không lộ tài nguyên; trong phạm vi nhưng thiếu quyền trả `403`, theo `decideAccess` hiện có.

## 7. Danh sách đơn vị

Dữ liệu tạm nằm ở `packages/db/src/seed/organizer-unit-tree-mock.json`: 40 đơn vị, 9 mục là giả định (`source_url` trống). Danh sách này **chưa được Đoàn – Hội ĐHĐN xác nhận**. Khi có bản chính thức, thay mảng `units` và giữ nguyên `key` của đơn vị không đổi.

## 8. Còn mở

- Đoàn – Hội ĐHĐN xác nhận danh sách đơn vị cấp ĐHĐN và cấp trường. Việc này thuộc T-431.

## 9. Hợp đồng đích của ADR-55

`data/api.json`, `data/db.json` và `data/ui.json` mô tả phần đang chạy nên chưa đổi. Task hiện thực sửa các tệp đó cùng mã. Mã API mới lấy số còn trống khi làm.

### 9.1. API

| API | Thay đổi |
|---|---|
| Mới: `POST /api/v1/admin/organizer-units` | Quản trị ĐHĐN cấp đơn vị. Nhận `name`, `unitType` (`YOUTH_UNION`, `STUDENT_ASSOCIATION`, `EQUIVALENT_UNIT`), `universityId` (chỉ với `EQUIVALENT_UNIT`, tùy chọn), `leadName`, `leadEmail`. Trả `201`, đơn vị `APPROVED`; tạo lời mời Chủ trì và nhật ký trong cùng giao dịch. `409` khi trùng tên, hoặc đã có Đoàn hay Hội cấp ĐHĐN |
| Mới: `POST /api/v1/admin/organizer-units/{unitId}/lead-invitation` | Gửi lại hoặc đổi email người được mời. Chỉ dùng khi đơn vị chưa có Chủ trì; có rồi thì `409` |
| Mới: `PUT /api/v1/admin/organizer-units/{unitId}/suspension` | Quản trị ĐHĐN tạm dừng hoặc mở lại. Nhận `suspended`, `reason`. Ghi nhật ký và báo cho thành viên đơn vị trong cùng giao dịch. `409` khi đơn vị chưa `APPROVED` hoặc đã ở trạng thái đó |
| `API-77`, `API-78` | Bắt buộc `parentUnitId`. Không nhận Đoàn, Hội cấp ĐHĐN đứng đầu nhánh, `EQUIVALENT_UNIT`, `FACULTY`, `UNIVERSITY` |
| `API-197` | Trả cấp trên theo quy tắc mới ở mục 2 |
| `API-118` | Giữ để Quản trị theo dõi; thêm hạn tự duyệt và trạng thái lời mời Chủ trì |
| `API-119` | Bỏ |
| `API-198` | Giữ để gắn cấp trên cho hồ sơ cũ; gắn xong thì tính 15 ngày từ lúc gắn |
| `API-199`, `API-200` | Giữ; `API-199` thêm hạn tự duyệt |

### 9.2. CSDL và job

- `organizer_units.unit_type` thêm `YOUTH_UNION_BRANCH` (Liên chi Đoàn), `STUDENT_ASSOC_BRANCH` (Liên chi Hội), `EQUIVALENT_UNIT`. Giữ `FACULTY`, `UNIVERSITY` cho dữ liệu cũ.
- `university_id` được trống với cả `EQUIVALENT_UNIT`.
- `contact_user_id` cho phép trống tới khi Chủ trì đầu tiên nhận lời mời.
- Thêm `suspended_at`, `suspended_reason`, `suspended_by_id`; giữ nguyên các giá trị `status`. Tạm dừng không đổi `APPROVED`.
- Mỗi loại Đoàn, Hội chỉ có một đơn vị cấp ĐHĐN không có cấp trên.
- Worker quét mỗi giờ. Hồ sơ còn 3 ngày: báo Chủ trì cấp trên, khóa chống trùng theo đơn vị và lần gửi. Hồ sơ quá hạn: khóa từng hồ sơ, kiểm lại trạng thái, hạn và cấp trên không bị tạm dừng, chuyển `APPROVED`, ghi nhật ký với `actor_id` trống và báo cho đại diện, thành viên đơn vị cùng Chủ trì cấp trên.

### 9.3. Giao diện

- `SC-21`: thêm loại đơn vị mới, bắt buộc chọn cấp trên, ghi rõ ai duyệt và ngày tự duyệt. Trường chưa có cấp trên được duyệt thì báo đơn vị đó cần đăng ký trước.
- `SC-22`, trang đơn vị trực thuộc: hiện số ngày còn lại trước khi hệ thống tự duyệt.
- `SC-36`: thêm nút cấp đơn vị, trạng thái và nút gửi lại lời mời, tạm dừng và mở lại kèm lý do; bỏ các nút duyệt.

### 9.4. Dữ liệu cũ

| Dữ liệu | Cách xử lý |
|---|---|
| CLB đang thuộc Đoàn trường (11/21 CLB trong dữ liệu mẫu) | Giữ nguyên cấp trên và quyền xem; chỉ chặn đăng ký mới |
| Khoa, Trường đã duyệt | Tiếp tục hoạt động |
| Khoa, Trường và đơn vị cấp ĐHĐN đang chờ duyệt | Quản trị xử lý hết trước khi triển khai |
| Hồ sơ khác đang chờ, chưa có cấp trên | Quản trị gắn cấp trên bằng `API-198`; không tự duyệt khi chưa có cấp trên |
| Hồ sơ đang chờ, đã có cấp trên | Tính lại 15 ngày từ ngày triển khai, tránh duyệt hàng loạt |
