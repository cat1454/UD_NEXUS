# T-430 · Phân quyền toàn hệ thống và cây đơn vị

Tài liệu chốt cho `T-430`, là chuẩn để làm và kiểm thử `T-431`–`T-439`.

- **Chức năng, quy tắc:** `N14`, `B10`, `A01`; `QT2`, `QT9`, `QT10`.
- **Quyết định:** [ADR-44](../project/06-tradeoff.md). Quyền NCKH chi tiết: [07 · Hợp đồng phân quyền NCKH](07-hop-dong-phan-quyen-nckh.md).
- **Trạng thái hiện tại** đối chiếu với mã trên `develop` tại `54799da`. Khi lệch với `data/api.json`, JSON là nguồn đúng cho phần đang chạy; mỗi task cập nhật JSON khi đổi hành vi.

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
| Cộng tác viên đơn vị | Hiện là mọi cuộc thi của đơn vị; sau T-435 là cuộc thi được giao | Chủ trì đơn vị | Chủ trì đơn vị | `organizer_members.role = COLLABORATOR` |
| Đơn vị cấp trên | Các đơn vị bên dưới | Đi theo vai trò Chủ trì, Cộng tác viên ở đơn vị cấp trên *(T-432)* | Như trên | Suy ra từ cây, không lưu riêng |
| Chủ trì cuộc thi | Một cuộc thi | Chủ trì đơn vị *(T-438)* | Chủ trì đơn vị; luôn còn ít nhất một | T-435 thêm |
| Cộng tác viên cuộc thi | Một cuộc thi | Chủ trì cuộc thi *(T-438)* | Chủ trì cuộc thi | T-435 thêm |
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

Quyền theo phạm vi không cộng dồn: là Quản trị ĐHĐN không tự có quyền BTC. Ai cần làm cả hai thì được cấp riêng vai trò BTC, và vẫn không được chấm điểm.

## 5. Chỗ lệch giữa mục tiêu và mã hiện tại

| # | Hiện tại | Mục tiêu | Xử lý ở |
|---|---|---|---|
| 1 | Duyệt đơn vị không kiểm người duyệt có thuộc đơn vị đó không (`apps/web/lib/admin/organizer-units/handlers.ts`), nên Quản trị ĐHĐN tự duyệt được đơn vị của mình | Chặn tự duyệt | T-432 |
| 2 | Cộng tác viên công bố và hẹn giờ công bố được (`apps/web/lib/results/publish-handler.ts`) | Chỉ Chủ trì | T-437 |
| 3 | Quyền BTC áp cho mọi cuộc thi của đơn vị (`packages/core/src/auth/authorization.ts`) | Cộng tác viên theo từng cuộc thi | T-435, T-436, T-437 |
| 4 | Cộng tác viên đơn vị tạo được cuộc thi (`API-83`) | Chỉ Chủ trì đơn vị | T-436 |
| 5 | Vai trò `ADMIN`, `STAFF` chỉ được gán trong seed, chưa có API cấp hay thu hồi | Có API, nhật ký, không gỡ Quản trị cuối cùng | T-434 |
| 6 | Mọi hồ sơ đơn vị do Quản trị ĐHĐN duyệt; chưa có cấp trên | Duyệt theo cấp quản lý | T-431, T-432 |
| 7 | `organizer_units.university_id` bắt buộc và chưa có loại Hội Sinh viên | Lưu được đơn vị cấp ĐHĐN và Hội Sinh viên | T-431 |
| 8 | Thống kê liên trường (`API-129`) chỉ Quản trị ĐHĐN xem | Đơn vị cấp trên xem phần bên dưới | T-427, T-432 |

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
| Gỡ Chủ trì hoặc Quản trị ĐHĐN cuối cùng, kể cả hai yêu cầu đồng thời | `409 CONFLICT` |

Ngoài phạm vi trả `404` để không lộ tài nguyên; trong phạm vi nhưng thiếu quyền trả `403`, theo `decideAccess` hiện có.

## 7. Danh sách đơn vị

Dữ liệu tạm nằm ở `packages/db/src/seed/organizer-unit-tree-mock.json`: 40 đơn vị, 9 mục là giả định (`source_url` trống). Danh sách này **chưa được Đoàn – Hội ĐHĐN xác nhận**. Khi có bản chính thức, thay mảng `units` và giữ nguyên `key` của đơn vị không đổi.

## 8. Còn mở

- Đoàn – Hội ĐHĐN xác nhận danh sách đơn vị cấp ĐHĐN và cấp trường.
- Thành viên BTC có được làm giám khảo cho cuộc thi của chính đơn vị mình không? `QT9` hiện chỉ loại người có xung đột đã khai và người từng cố vấn cho đội.
