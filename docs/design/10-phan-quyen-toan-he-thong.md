# T-430 · Phân quyền toàn hệ thống và cây đơn vị

Tài liệu chốt cho `T-430`, là chuẩn để làm và kiểm thử `T-431`–`T-439`.

- **Chức năng, quy tắc:** `N14`, `B10`, `A01`; `QT2`, `QT9`, `QT10`.
- **Quyết định:** [ADR-44](../project/06-tradeoff.md). Quyền NCKH chi tiết: [07 · Hợp đồng phân quyền NCKH](07-hop-dong-phan-quyen-nckh.md).
- **Trạng thái hiện tại** đối chiếu với mã trên `develop` tại `54799da`, cộng ba sửa đổi đi cùng tài liệu này (mục 5). Khi lệch với `data/api.json`, JSON là nguồn đúng cho phần đang chạy; mỗi task cập nhật JSON khi đổi hành vi.

## 1. Đơn vị và vai trò là hai thứ khác nhau

- **Đơn vị** là tổ chức: Đoàn, Hội Sinh viên, CLB, Khoa.
- **Vai trò** là quyền của một người trong một phạm vi. Một người giữ được nhiều vai trò ở nhiều đơn vị và cuộc thi.
- Đăng nhập bằng tài khoản cá nhân. Email chung của đơn vị hoặc cuộc thi chỉ để liên hệ.

## 2. Cây đơn vị

| Quy tắc | Nội dung |
|---|---|
| Hai nhánh ngang cấp | Đoàn và Hội Sinh viên, từ cấp ĐHĐN xuống cấp trường. Hai nhánh không duyệt và không xem số liệu nội bộ của nhau |
| Một cấp trên trực tiếp | Mỗi đơn vị có tối đa một. Cây không có vòng lặp và không cố định số cấp |
| CLB | Tự chọn Đoàn trường hoặc Hội Sinh viên trường của trường mình. CLB không làm cấp trên |
| Khoa | Vẫn tự đăng ký tổ chức cuộc thi, không quản lý CLB, do Quản trị ĐHĐN duyệt |
| Quản trị ĐHĐN | Vai trò vận hành hệ thống, nằm ngoài cây |

Nguyên tắc: **duyệt một cấp, xem nhiều cấp, không sửa hộ.**

| Việc với đơn vị cấp dưới | Cấp trên trực tiếp | Cấp cao hơn | Quản trị ĐHĐN |
|---|---|---|---|
| Duyệt, từ chối, yêu cầu bổ sung hồ sơ | Chủ trì | Không | Khi không có cấp trên hoạt động, hoặc hồ sơ chờ quá 7 ngày kể từ lần gửi gần nhất |
| Xem cuộc thi, thống kê | Có | Có | Có |
| Duyệt từng cuộc thi | Không, chỉ nhận thông báo khi phát hành | Không | Không |
| Sửa cuộc thi, điểm, kết quả | Không | Không | Không |

Không ai duyệt đơn vị mà mình là đại diện hoặc thành viên, kể cả Quản trị ĐHĐN.

**Để sau demo:** tạm dừng đơn vị; chuyển CLB sang đơn vị quản lý khác.

## 3. Vai trò: ai cấp, ai thu hồi

| Vai trò | Phạm vi | Ai cấp | Ai thu hồi | Lưu ở đâu |
|---|---|---|---|---|
| Khách | Công khai | – | – | Không có tài khoản |
| Quản trị ĐHĐN | Toàn hệ thống | Quản trị ĐHĐN khác *(T-434)* | Quản trị ĐHĐN khác *(T-434)* | `users.system_role = ADMIN` |
| Chủ trì đơn vị | Đơn vị và mọi cuộc thi của đơn vị | Người đăng ký đơn vị tự có; Chủ trì khác mời | Chủ trì khác; luôn còn ít nhất một | `organizer_members.role = LEAD` |
| Cộng tác viên đơn vị | Cuộc thi được giao | Chủ trì đơn vị | Chủ trì đơn vị | `organizer_members.role = COLLABORATOR` |
| Đơn vị cấp trên | Các đơn vị bên dưới | Đi theo vai trò Chủ trì, Cộng tác viên ở đơn vị cấp trên *(T-432)* | Như trên | Suy ra từ cây, không lưu riêng |
| Chủ trì cuộc thi | Một cuộc thi | Người tạo cuộc thi tự có; Chủ trì đơn vị chỉ định hoặc Chủ trì cuộc thi đổi vai trò, mời (`API-194`, `API-195`) | Chủ trì đơn vị hoặc Chủ trì cuộc thi (`API-196`); luôn còn ít nhất một | `competition_organizers.role = LEAD` |
| Cộng tác viên cuộc thi | Một cuộc thi | Chủ trì cuộc thi hoặc Chủ trì đơn vị (`API-194`, `API-195`) | Như trên | `competition_organizers.role = COLLABORATOR` |
| Trưởng Ban giám khảo | Một vòng thi | BTC chỉ định trong số giám khảo đủ điều kiện | BTC chỉ định lại | `rounds.chair_id` |
| Giám khảo | Một cuộc thi, chấm bài được phân công | BTC mời, người được mời nhận | BTC | `invitations` loại `JUDGE`, `ACCEPTED` |
| Cố vấn | Một cuộc thi, đội đã đặt lịch | BTC mời, người được mời nhận | BTC | `invitations` loại `MENTOR`, `ACCEPTED` |
| Trưởng nhóm | Một đội | Người tạo đội; Trưởng nhóm cũ chuyển giao | Chuyển giao hoặc rút đội | `team_members.role = LEADER` |
| Thành viên | Một đội | Trưởng nhóm, qua mã mời hoặc các luồng ghép đội | Tự rời hoặc Trưởng nhóm loại | `team_members.role = MEMBER` |

## 4. Ma trận quyền mục tiêu

Ký hiệu: **✓** được làm · **○** chỉ xem · **–** không được. "Chủ trì" gồm Chủ trì cuộc thi và Chủ trì đơn vị sở hữu cuộc thi.

| Việc | Quản trị ĐHĐN | Đơn vị cấp trên | Chủ trì | Cộng tác viên | Trưởng BGK | Giám khảo | Cố vấn |
|---|---|---|---|---|---|---|---|
| Quản lý tên miền, kiểm duyệt, nhật ký, vai trò hệ thống | ✓ | – | – | – | – | – | – |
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

## 6. Ca kiểm thử bắt buộc

| Ca | Kết quả |
|---|---|
| Chủ trì Đoàn trường duyệt CLB trực thuộc | Được |
| Đoàn ĐHĐN duyệt CLB thuộc Đoàn trường | `403 FORBIDDEN` |
| Hội Sinh viên trường mở hồ sơ CLB thuộc Đoàn trường | `404 NOT_FOUND` |
| Người duyệt là đại diện hoặc thành viên của đơn vị đang duyệt | `403 FORBIDDEN` |
| Quản trị ĐHĐN duyệt hồ sơ có cấp trên hoạt động, đúng 7 ngày và quá 7 ngày | Đúng 7 ngày bị chặn, quá 7 ngày được |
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
