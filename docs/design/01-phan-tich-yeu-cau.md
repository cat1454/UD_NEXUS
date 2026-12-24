<!-- TỰ SINH bằng `python scripts/design/build_sheet.py` từ docs/design/data/*.json và docs/project/plan.json. Đừng sửa tay. -->

# Tab 1 · Phân tích yêu cầu

## 1.1. Thông tin chung

| Mục | Nội dung |
|---|---|
| Thành viên | TV1: Huỳnh Phước Phú (@cat1454 — Tech Lead, 40%) · TV2: Nguyễn Thị Cẩm Tuyền (@lacachua — Core Dev, 20%) · TV3: Huỳnh Mỹ Ngọc (@hmngoc476 — Core Dev, 20%) · TV4: Nguyễn Thị Thư (@ntthuw — Full-stack, 10%) · TV5: Trần Hữu Đạt (@tranhuudat1809-tech — Full-stack & QA, 10%) |
| Nhóm | Nhóm 5 thành viên · 65 chức năng · QT1–QT17 |
| Dự án | UD_NEXUS — Hệ sinh thái Đổi mới Sáng tạo & Nghiên cứu Đại học Đà Nẵng |
| Đơn vị thụ hưởng / triển khai | Đại học Đà Nẵng (ĐHĐN) — các trường thành viên, Ban Tổ Chức cuộc thi đổi mới sáng tạo Đơn vị chủ trì NCKH, sinh viên và GVHD. |
| Ngày bắt đầu Milestone 1 | 2026-12-03 |
| Hạn hoàn thành Milestone 1 | 2026-12-07 |
| Mốc bàn giao & demo v1.0 | 2027-01-09 |
| Link repository | https://github.com/cat1454/UD_NEXUS |
| Link GitHub Project | https://github.com/users/cat1454/projects/3 |

## 1.2. Làm rõ phạm vi và điểm cần xác nhận

| STT | Hạng mục | Kết luận / phương án đề xuất | Trạng thái / đầu mối chốt | Ảnh hưởng tới thiết kế |
|---|---|---|---|---|
| 1 | Phạm vi loại trừ (Out of Scope) | Chốt ngoài phạm vi v1.0: kết nối API hệ thống đào tạo của từng trường, đồng bộ điểm rèn luyện, đăng nhập Microsoft 365 theo tenant (v1.0 triển khai Google OIDC trước, giữ sẵn schema mở rộng), ghép đội theo lịch rảnh/cơ sở, tiêu chí chấm có trọng số phức hợp, chứng nhận PDF có QR, kho kế thừa dự án liên khóa, mọi tính năng AI/LLM, ứng dụng di động gốc. Kênh Zalo OA/ZNS là tùy chọn, chỉ làm nếu còn thời gian. | Đã chốt (nội bộ) | Khóa phạm vi phiên bản 1.0 ở Milestone 1; các hạng mục ngoài phạm vi để sau v1.0 |
| 2 | Không dùng AI cho Phiên ghép đội và Bảng tin | Chốt: lọc nhận định theo quy tắc (độ dài ≥ 40 ký tự, trùng lặp, chép nguyên đề, ngôn từ, số điện thoại, liên kết); sinh viên tự chọn mảng mạnh; câu hỏi gợi mở do BTC soạn sẵn; Thẻ tổng kết gồm đề bài, nhận định và ý đã ghim. | Đã chốt | Bỏ hàng đợi LLM, vector nhúng, ngân sách AI khỏi Tab 2 và Tab 3 |
| 3 | Kiểu phòng của Phiên ghép đội (QT4, QT5) | Chốt: chỉ 2 kiểu phòng — 1-1 (hai cá nhân, ưu tiên khác trường rồi khác mảng) và Đội–ứng viên (đội RECRUITING do Trưởng nhóm đăng ký gặp 1 cá nhân có mảng mạnh đúng mảng đội cần). Kết quả phòng = lựa chọn thấp hơn của hai bên (REVEAL > SAVE_CONNECTION > END); Trưởng nhóm quyết định ở phòng Đội–ứng viên. | Đã chốt | drop_registrations.kind, drop_rooms.kind, drop_reveal_choices; bỏ ngưỡng tối thiểu 6 người |
| 4 | Kết nối trên Bảng tin (QT5, QT6) | Chốt: sau khi có bình luận, chủ bài hoặc người bình luận gửi yêu cầu Kết nối; bên kia chấp nhận mới mở kênh ẩn danh 1-1 thời hạn 72 giờ; yêu cầu không trả lời tự hết hạn sau 72 giờ. Mỗi bên chọn Xem danh tính bất kỳ lúc nào (hủy được khi bên kia chưa chọn), hạn chót 24 giờ sau khi kênh hết hạn; cả hai cùng chọn mới mở danh tính; không báo từ chối. | Đã chốt | feed_connections (requester_id, reveal_by_poster, reveal_by_commenter, reveal_deadline) |
| 5 | Lịch phiên 20:00 khi kiểm thử và demo 9/1/2027 | Chốt (nội bộ): giữ lịch cố định 20:00/20:05 theo đặc tả, bổ sung quyền cho BTC/Admin mở một "phiên thử" ngay lập tức với cùng thời lượng để demo và kiểm thử E2E (đồng hồ giả lập). Phiên thử gắn cờ is_trial = true và loại khỏi thống kê N11. | Đã chốt (TV1 · 06/12/2026) | drop_sessions.is_trial; endpoint tạo phiên thử cho BTC/Admin |
| 6 | Phạm vi bàn giao v1.0 đến mốc 9/1/2027 | Chốt: Milestone 2 (MVP, đến 21/12) là luồng cuộc thi lõi trên staging: xác thực Google OIDC, cổng cuộc thi, đơn vị tổ chức, lập đội, soạn và nộp bài, chấm điểm, công bố hai lớp. Milestone 3 (đến 04/01) là Phiên ghép đội, kiểm duyệt, Bảng tin và đầy đủ chức năng v1.0 trên production. Tuần 05–09/01 đóng băng tính năng, kiểm thử chấp nhận, diễn tập vận hành và bàn giao bản v1.0 sẵn sàng chạy cuộc thi thí điểm ĐHĐN. | Đã chốt | Tab 4 chia task theo 3 milestone phát triển và 1 tuần ổn định |
| 7 | Tên miền thư điện tử chính thức của các trường (QT1) | Chốt bộ danh sách nền theo rà soát DNS MX (T-005, ADR-15): v1.0 triển khai Google OIDC trước; email Google Workspace thuộc danh sách được cấp DOMAIN_VERIFIED ngay, còn sinh viên dùng Gmail cá nhân (gồm các trường Microsoft 365) xác minh nhanh bằng mã OTP 6 số gửi tới email trường thuộc email_domains đang kích hoạt (giữ khai báo Trường + MSSV ở U02 làm dự phòng). Bảng nền email_domains (university_code, domain, account_type, provider, is_active): DUT (sv1.dut.udn.vn\|STUDENT\|MICROSOFT\|true, dut.udn.vn\|STAFF\|MICROSOFT\|true); DUE (due.udn.vn\|STUDENT\|MICROSOFT\|true, due.edu.vn\|STAFF\|MICROSOFT\|true; bỏ sv.due.udn.vn vì chỉ là bản ghi xác minh domain); VKU (vku.udn.vn\|STUDENT\|GOOGLE\|true); UTE (sv.ute.udn.vn\|STUDENT\|MICROSOFT\|true, ute.udn.vn\|STAFF\|MICROSOFT\|true); UED (ued.udn.vn\|STUDENT\|MICROSOFT\|true); UFLS (sv.ufl.udn.vn\|STUDENT\|MICROSOFT\|true, ufl.udn.vn\|STAFF\|MICROSOFT\|true); SMP (sv.smp.udn.vn\|STUDENT\|MICROSOFT\|true, smp.udn.vn\|STAFF\|MICROSOFT\|true); VNUK (vnuk.edu.vn\|STUDENT\|GOOGLE\|true, vnuk.udn.vn\|STAFF\|MICROSOFT\|true); UDCK (sv.kontum.udn.vn\|STUDENT\|MICROSOFT\|true, kontum.udn.vn\|STAFF\|GOOGLE\|true). Các trường khác có thể đối chiếu/bổ sung dần qua màn quản trị A02; giữ sẵn tenant_id cho OIDC Microsoft 365 sau v1.0. | Đã chốt (T-005 · 07/12/2026); tên miền mới bổ sung qua màn quản trị A02 (T-027). | email_domains (university_code/university_id, domain, account_type, provider, tenant_id, is_active); seed T-011 tại packages/db/src/seed/email-domains-seed.json; users.school_email (UNIQUE); Redis OTP verify_email:{userId} |
| 8 | Tham số vận hành mặc định | Chốt áp dụng bộ tham số mặc định tại mục 5 sheet Hướng dẫn của đặc tả cho đợt thí điểm (mã mời 7 ngày, 10 lần sai/giờ/tài khoản và 30 lần/giờ/IP, phiên 7 ngày / 30 phút không hoạt động với Admin/BTC/Giám khảo, gia hạn 24 giờ tối đa 1 lần/vòng trong vòng tối đa 2 giờ sau hạn chót theo API-91, ngưỡng tạm ẩn 3 báo cáo từ 3 tài khoản, tệp 20 MB); toàn bộ đọc từ biến môi trường để điều chỉnh không cần sửa mã. | Đã chốt mặc định thí điểm (TV1 · 06/12/2026) | Tham số lưu trong cấu hình môi trường, không hard-code |
| 9 | Đăng nhập Google OIDC trước, xác minh email trường bằng OTP 6 số, không có mật khẩu nội bộ | Chốt: v1.0 triển khai đăng nhập Google theo OpenID Connect (Authorization Code + PKCE, state, nonce); đẩy đăng nhập OIDC Microsoft 365 sang sau v1.0 nhưng vẫn kích hoạt tên miền MICROSOFT trong email_domains để xác minh tự động bằng mã OTP 6 số gửi tới email trường (ADR-15). Chỉ cấp huy hiệu DOMAIN_VERIFIED khi (a) Google email_verified = true và khớp email_domains, hoặc (b) xác minh thành công mã OTP 6 số gửi tới school_email khớp email_domains đang kích hoạt (mỗi school_email chỉ gắn tối đa 1 tài khoản). Môi trường dev/test có đăng nhập giả lập (tự tắt khi NODE_ENV=production). | Đã chốt | Không có bảng mật khẩu, token kích hoạt hay quên mật khẩu; users.school_email UNIQUE; OTP lưu hash trên Redis (TTL 10 phút) |
| 10 | Vai trò BTC, Giám khảo, Cố vấn là vai trò theo phạm vi | Chốt: users.system_role chỉ có STUDENT, STAFF, ADMIN. Quyền BTC nằm ở organizer_members (theo đơn vị); Giám khảo và Cố vấn được cấp theo từng cuộc thi khi nhận lời mời (invitations ACCEPTED, accepted_by_id); quyền trên từng bài hoặc từng đội còn xét judge_assignments và mentor_bookings. BTC rút Giám khảo/Cố vấn bằng cách chuyển lời mời sang REVOKED (API-168, D21). Hàm bảo vệ kiểm vai trò + phạm vi (N14). | Đã chốt | Một người có thể vừa là sinh viên vừa là Cố vấn ở cuộc thi khác |
| 11 | Quy mô đội và tiêu chí liên trường (QT3) | Chốt: mỗi cuộc thi cấu hình min_team_size, max_team_size và min_universities (mặc định 1 — không bắt buộc liên trường; BTC bật ≥ 2 khi cuộc thi yêu cầu). Đội chưa đạt vẫn tạo được ở trạng thái RECRUITING và không qua được kiểm tra tiền nộp. | Đã chốt | competitions.min_team_size, max_team_size, min_universities |
| 12 | Pháp lý dữ liệu cá nhân (QT12) | Chốt: tuân thủ Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 và Nghị định 356/2025/NĐ-CP; ghi chấp thuận theo từng mục đích, cho xuất và xóa/ẩn danh hóa dữ liệu, nhật ký thảo luận lưu tối đa 90 ngày (trừ bằng chứng của báo cáo đang xử lý). | Đã chốt | consent_records, data_requests, users.anonymized_at; tác vụ dọn dữ liệu hằng đêm |
| 13 | Hạ tầng triển khai staging và production | Chốt: đóng gói 100% bằng Docker Compose (Web Next.js, Realtime Socket.IO, Worker BullMQ, PostgreSQL, Redis, MinIO S3-compatible). Staging chạy trên máy chủ Ubuntu 24.04 tự dựng (4 nhân/8 luồng, 8 GB RAM, SSD, LAN) qua Cloudflare Tunnel + Tailscale do TV1 thiết lập (W1 chuẩn bị tên miền và bí mật ở T-190, W2 dựng máy chủ ở T-048); Production triển khai trên VM máy chủ ĐHĐN (≥ 4 vCPU / 8 GB RAM / 100 GB SSD) tên miền nexus.udn.vn, chạy sau Reverse Proxy/SSL (OpenResty, chứng chỉ *.udn.vn) của ĐHĐN (đọc IP client từ X-Forwarded-For theo số lớp proxy tin cậy, bật WebSocket /socket.io/). | Đã chốt | docs/project/05-trien-khai.md |
| 14 | Cách làm việc tốc độ cao với AI hỗ trợ | Chốt: mỗi task ≤ 4 giờ; code có thể sinh bằng AI nhưng bắt buộc người phụ trách đọc hiểu, viết/duyệt test và 1 thành viên khác review PR (human in the loop). Không merge code chưa có test cho QT liên quan. | Đã chốt | Definition of Done trong docs/project/04-phuong-phap.md |
| 15 | NCKH trong demo | Một GVHD và một đơn vị chủ trì. Nhóm nghiên cứu độc lập với đội thi. GVHD xác nhận trước khi đơn vị duyệt. | Đã chốt | R01–R08 |
| 16 | Lab-to-Market | Chuyển tiếp hai chiều, tạo bản nháp và giữ quyền tại nguồn. | Đã chốt | R09–R10 |
| 17 | Lộ trình NCKH | Sau demo: báo cáo giữa kỳ, phản hồi GVHD, phản biện kín, hội đồng, kinh phí, biểu mẫu, lưu bài báo/poster/kỷ yếu và xác nhận giờ NCKH. Cấp trường, ĐHĐN, Euréka và giải cấp Bộ xét theo thể lệ từng đợt. | Sau demo | Chưa đưa vào tải demo |
| 18 | Phân quyền chi tiết NCKH (T-151) | Chốt: chỉ sinh viên làm chủ nhiệm; GVHD thấy đề tài từ lần gửi đầu, cán bộ đơn vị thấy từ khi GVHD đồng ý lần đầu, cả hai vẫn thấy khi hồ sơ bị trả về; lời mời PENDING chuyển EXPIRED khi gửi thuyết minh và báo người được mời; được mời lại người đã từ chối hoặc hết hạn sau 24 giờ (tham số môi trường). | Đã chốt (TV1 · 07/12/2026) | QT13; API-135, API-137, API-139, API-144, API-145, API-148; docs/design/07-hop-dong-phan-quyen-nckh.md |
| 19 | Cây đơn vị và phân quyền toàn hệ thống (T-430) | Chốt: Đoàn và Hội Sinh viên là hai nhánh ngang cấp; CLB tự chọn Đoàn trường hoặc Hội Sinh viên trường làm đơn vị quản lý trực tiếp; duyệt một cấp, xem nhiều cấp, cấp trên không sửa cuộc thi hay kết quả; Quản trị ĐHĐN nằm ngoài cây, duyệt khi không có cấp trên hoạt động hoặc hồ sơ chờ quá 7 ngày; không ai tự duyệt đơn vị của mình; quyền BTC chuyển sang từng cuộc thi; người trong BTC của một cuộc thi không làm giám khảo cho chính cuộc thi đó. Tạm dừng đơn vị và chuyển đơn vị quản lý để sau demo. Danh sách đơn vị đang dùng dữ liệu tạm, chờ Đoàn – Hội ĐHĐN xác nhận. Quyết định 20 đổi cách cấp, duyệt, tạm dừng đơn vị và đơn vị quản lý của CLB. | Đã chốt quy tắc (TV1 · 22/12/2026); danh sách đơn vị chờ Đoàn – Hội ĐHĐN | QT2, QT9, QT10; ADR-44; docs/design/10-phan-quyen-toan-he-thong.md; hiện thực ở T-431–T-439 |
| 20 | Cấp đơn vị cấp ĐHĐN và tự duyệt sau 15 ngày | Chốt: Quản trị ĐHĐN cấp Đoàn Thanh niên ĐHĐN, Hội Sinh viên ĐHĐN và Ban/Đơn vị tương đương, mời Chủ trì qua email, không dùng mật khẩu; đơn vị từ cấp trường trở xuống tự đăng ký và bắt buộc chọn cấp trên; Liên chi Đoàn thuộc Đoàn trường, Liên chi Hội và CLB/Đội/Nhóm thuộc Hội Sinh viên trường; Chủ trì cấp trên trực tiếp duyệt, nhắc một lần khi còn 3 ngày, quá 15 ngày thì hệ thống tự duyệt, Quản trị không duyệt thay; Quản trị tạm dừng và mở lại được đơn vị kèm lý do; Khoa và Trường thành viên gộp vào Ban/Đơn vị tương đương. Điều chỉnh QT2 và A01 của đặc tả gốc, vốn ghi Quản trị viên phê duyệt lần đầu. | Đã chốt (TV1 · 24/12/2026) | QT2, B10, A01; ADR-55; docs/design/10-phan-quyen-toan-he-thong.md mục 9; chưa có task |

## 1.3. Quy tắc nghiệp vụ và cách hiện thực

| Mã | Chức năng | Cách hiện thực | Kiểm ở bước nào | Ca vi phạm cần test |
|---|---|---|---|---|
| QT1 | G05, U01, U02, A01, A02, B12 | Cấp university_id và verification_status = DOMAIN_VERIFIED khi: (a) email đăng nhập Google OIDC (email_verified = true) khớp email_domains đang kích hoạt, hoặc (b) tài khoản email cá nhân xác minh thành công mã OTP 6 số (Redis TTL 10 phút, tối đa 5 lần sai) gửi tới school_email thuộc email_domains đang kích hoạt (UNIQUE theo LOWER(school_email), không tự nâng system_role). Trường hợp dự phòng không dùng email trường bắt buộc khai báo Trường + MSSV (U02) ở trạng thái UNVERIFIED cho tới khi BTC (B12) hoặc Admin (A01) xác minh. Khi áp chế tài ACCOUNT_LOCK: account_status = SUSPENDED, thu hồi mọi auth_sessions đang mở trong cùng transaction và phát sự kiện Redis Pub/Sub user:suspended để tiến trình Realtime ngắt ngay các kết nối Socket.IO; tài khoản SUSPENDED đăng nhập lại chỉ nhận phiên hạn chế SUSPENDED_APPEAL_ONLY (chỉ mở API-04, API-05, API-71, API-72 để thực hiện quyền khiếu nại 1 lần theo QT11; mọi route khác trả 403 ACCOUNT_SUSPENDED và chặn Socket.IO). ANON_RESTRICTED chặn các thao tác ẩn danh. | Callback đăng nhập OIDC; xác minh OTP email trường (U02); tạo/gia nhập đội; mọi request qua hàm bảo vệ (đọc account_status) | Email cá nhân chưa xác minh OTP và chưa khai báo MSSV tham gia đội → 403 STUDENT_IDENTITY_REQUIRED; email_verified = false nhưng đúng tên miền → không cấp huy hiệu; dùng 1 school_email xác minh cho tài khoản thứ 2 → 409 SCHOOL_EMAIL_TAKEN; nhập sai OTP 5 lần → 400 OTP_MAX_ATTEMPTS; tài khoản SUSPENDED gọi API → 403 ACCOUNT_SUSPENDED; ANON_RESTRICTED gửi bình luận → 403 ANON_RESTRICTED |
| QT2 | B10, A01, B01, B02, B11 | organizer_units.status phải là APPROVED mới tạo/phát hành cuộc thi; hàm bảo vệ kiểm người gọi là organizer_members của đơn vị sở hữu cuộc thi (LEAD được mời/thu hồi thành viên, COLLABORATOR chỉ thao tác nghiệp vụ, không tạo cuộc thi hay công bố kết quả). Quyền trên từng cuộc thi lưu ở competition_organizers: LEAD của đơn vị có quyền trên mọi cuộc thi của đơn vị, COLLABORATOR của đơn vị chỉ có quyền ở cuộc thi được giao; API cấu hình, vòng, đội, lời mời đã dùng quy tắc này (T-436); API phân công chấm, kết quả và xuất dữ liệu chuyển ở T-437. LEAD của cuộc thi hoặc của đơn vị mời, giao, đổi vai trò và thu hồi BTC của cuộc thi (API-193…196); cuộc thi luôn còn ít nhất một LEAD khi thao tác qua các API này. Người thuộc BTC của một đơn vị hoặc một cuộc thi nhận phiên 30 phút không hoạt động, tối đa 12 giờ. ADR-55 (đã chốt, chưa có trong mã): đơn vị thành APPROVED khi do Quản trị ĐHĐN cấp, được Chủ trì cấp trên trực tiếp duyệt, hoặc được hệ thống tự duyệt sau 15 ngày. | Tạo cuộc thi (B01); mọi API /organizer/* | Đơn vị PENDING tạo cuộc thi → 403 UNIT_NOT_APPROVED; BTC đơn vị A sửa cuộc thi đơn vị B → 404 NOT_FOUND; COLLABORATOR mời thành viên → 403 FORBIDDEN; COLLABORATOR tạo cuộc thi → 403 FORBIDDEN; COLLABORATOR của cuộc thi A gọi API cuộc thi B cùng đơn vị → 404 NOT_FOUND; COLLABORATOR phát hành cuộc thi được giao → 403 FORBIDDEN; gỡ hoặc hạ LEAD cuối cùng của cuộc thi → 409 CONFLICT; Admin duyệt đơn vị của chính mình → 403 FORBIDDEN |
| QT3 | U05, U06, U08, N04, N07 | Hàm thuần checkTeamEligibility(members, competition) trong packages/core tính sĩ số và số trường khác nhau; cập nhật teams.status (RECRUITING/ELIGIBLE) trong cùng transaction mỗi khi thêm/bớt thành viên. Đội lập từ Phiên ghép đội hoặc Bảng tin vẫn được tạo khi chưa đạt. API-159 rút đội trước lần nộp chính thức: khóa đội, chuyển WITHDRAWN và đặt team_members.left_at = now() cho mọi thành viên đang hoạt động trong cùng transaction, giải phóng ràng buộc một đội mỗi cuộc thi và giữ lịch sử. | Thêm/bớt thành viên; danh sách kiểm tra tiền nộp (U08); lập đội từ phòng (N04) và từ liên hệ (N07) | Đội cùng trường nộp bài khi min_universities = 1 (mặc định) → 200 SUBMITTED; đội 3 người cùng 1 trường nộp bài khi min_universities = 2 → 409 INTER_SCHOOL_REQUIRED; gia nhập đội đủ max_team_size → 409 TEAM_FULL; nhóm lộ diện cùng trường → đội tạo được nhưng status = RECRUITING khi min_universities >= 2 |
| QT4 | N01, N02 | Đăng ký theo kind INDIVIDUAL/TEAM; Cổng lọc theo quy tắc chạy khi gửi và khi chỉnh sửa, luôn lưu drop_registrations với filter_status (ACCEPTED\|REJECTED) + lý do để người dùng xem/sửa (chỉ trả 422 STATEMENT_REJECTED nếu xác nhận vào phiên khi vẫn REJECTED). Thuật toán ghép phòng (hàm thuần, hạt giống ngẫu nhiên lưu ở drop_sessions) chạy trên Worker lúc chuyển MATCHING: ghép Đội–ứng viên trước (mảng mạnh = mảng đội cần, ưu tiên trường chưa có trong đội, dự phòng secondary_axis), rồi ghép 1-1 (ưu tiên khác trường, rồi khác mảng). Phòng Đội–ứng viên chỉ ENDED_EARLY khi Trưởng nhóm hoặc Ứng viên rời phòng quá 60 giây. Người/đội chưa ghép được nhận cờ ưu tiên đợt sau. | Gửi/sửa nhận định; tác vụ 20:00/20:05 của Worker | Nhận định 30 ký tự → lưu filter_status = REJECTED kèm lý do (422 STATEMENT_REJECTED nếu cố xác nhận vào phiên); chép nguyên đề → REJECTED; thành viên thường đăng ký đội → 403 NOT_TEAM_LEADER; đội đủ người đăng ký → 409 TEAM_FULL; số người lẻ → 1 người nhận cờ ưu tiên; cùng hạt giống cho cùng kết quả |
| QT5 | N03, N04, N06, N07 | Bí danh hiển thị thay danh tính trong mọi payload Socket.IO/REST của phòng và kênh. Lựa chọn cuối phiên lưu ở drop_reveal_choices (unique theo phòng + người); khi hết 1,5 phút, Worker tính outcome = lựa chọn thấp hơn (kèm recheck điều kiện lập/gia nhập đội trong transaction) và chỉ trả danh tính khi outcome chốt là TEAM_FORMED hoặc CANDIDATE_JOINED. Bảng tin: danh tính chỉ trả khi reveal_by_poster và reveal_by_commenter đều true. | Xử lý kết thúc phòng (Worker); API lấy thông tin phòng/kênh | Một bên REVEAL, bên kia SAVE_CONNECTION → outcome CONNECTION_SAVED, không lộ danh tính; API phòng trả về họ tên khi chưa đồng ý → test phải thất bại; Bảng tin chỉ một bên chọn xem → không có danh tính trong response |
| QT6 | N05, N06, N07, N03 | Yêu cầu kết nối chỉ hợp lệ giữa chủ bài và người đã bình luận trên chính bài đó; partial unique index một yêu cầu/kênh đang hoạt động mỗi cặp; partial unique index (REQUESTED, OPEN, REVEALED) và khi mở kênh khóa dòng bài đăng và đếm tối đa 5 kênh có status IN ('OPEN','REVEALED') AND expires_at > now() mỗi bài trong cùng transaction. Worker hết hạn yêu cầu (72 giờ), đóng kênh (72 giờ) và đóng hạn chọn (thêm 24 giờ). Mọi nội dung hệ thống tự sinh trong phòng gắn drop_messages.kind = SYSTEM_PROMPT hoặc SYSTEM_NOTICE (nhãn 'Hệ thống'). | Gửi/chấp nhận yêu cầu; tác vụ hết hạn của Worker | Người chưa bình luận gửi yêu cầu → 403 FORBIDDEN; gửi yêu cầu thứ hai cùng cặp → 409 CONNECTION_REQUEST_EXISTS; kênh thứ 6 của một bài → 409 CONNECTION_LIMIT_REACHED; gửi tin sau khi kênh hết hạn → 409 CONNECTION_NOT_OPEN |
| QT7 | U07, U08, B04 | Chỉ Trưởng nhóm gọi API nộp; hạn chót lấy từ rounds.submission_deadline (UTC) so với giờ máy chủ. Mỗi lần lưu tạo submission_versions; khóa theo trường bằng Redis SET NX với TTL 60 giây, gia hạn bằng heartbeat. Gia hạn 24 giờ (tối đa 1 lần/vòng, thực hiện trong vòng tối đa 2 giờ sau hạn chót theo API-91) cập nhật rounds.submission_deadline, tăng extension_count, ghi audit_logs và outbox thông báo trong cùng transaction. OFFICIAL/LINK_FIX lưu manifest bất biến linksSnapshot[] và filesSnapshot[{fileId, objectKey, sha256, originalName}] trong submission_versions.content; nháp mới không sửa bản chính thức (D14). | Lưu nháp; nộp chính thức; gia hạn (B04) | Thành viên thường nộp → 403 NOT_TEAM_LEADER; nộp sau hạn → 409 DEADLINE_PASSED; hai người sửa cùng trường → người sau nhận 423 FIELD_LOCKED; gia hạn lần 2 → 409 EXTENSION_ALREADY_USED |
| QT8 | U08, N08, J02 | Hàm kiểm tra liên kết chạy phía máy chủ: chỉ HTTPS, tên miền trong danh sách cho phép, phân giải DNS và chặn IP nội bộ/loopback/link-local (IPv4 và IPv6), ghim địa chỉ IP đã kiểm tra vào HTTP agent (lookup callback) ở từng bước chuyển hướng (tối đa 3, chống DNS Rebinding TOCTOU), thời gian chờ 5 giây, đọc tối đa 1 MB; nhận diện trang đăng nhập Google Drive. Kết quả lưu ở submission_links.check_status. Trước khi chấm, Worker kiểm lại; lỗi thì submission chuyển LINK_FIX_REQUIRED và mở hạn sửa 24 giờ. | Danh sách kiểm tra tiền nộp; tác vụ kiểm lại trước chấm | http:// → BLOCKED_DOMAIN; tên miền ngoài danh sách → 400 LINK_DOMAIN_NOT_ALLOWED; tên miền trỏ về 127.0.0.1 hoặc 169.254.169.254 → chặn; chuyển hướng sang tên miền lạ → chặn; Drive riêng tư → PRIVATE |
| QT9 | J01, B07, J03, J06, B08, A04 | Phân công (B07) loại người có judge_conflicts với đội/khoa hoặc từng có mentor_bookings với đội; mỗi bài nộp ≥ 2 judge_assignments. Nộp bảng điểm khóa scores.status = LOCKED và tính lại trung bình trong cùng transaction. Mở khóa chỉ BTC, bắt buộc lý do, ghi audit_logs. Không có API sửa điểm cho Admin. B08 tổng hợp từ ít nhất hai bảng điểm đã khóa của giám khảo hợp lệ cho mỗi bài. Khi bằng điểm tổng hợp, lần lượt so trung bình cộng từng tiêu chí qua các giám khảo đó theo rubric_criteria.tie_break_priority (1 ưu tiên cao nhất), không làm tròn trung gian. Còn bằng thì BTC ghi quyết định và audit. Với cuộc thi mới, Trưởng BGK xác nhận cả phá hòa và lựa chọn khác hạng có giải trình. | Phân công; chấm/khóa; mở khóa; tổng hợp xếp hạng | Phân công Giám khảo có COI → 409 COI_CONFLICT; Cố vấn của đội được phân công chấm đội đó → 409 COI_CONFLICT; phân công người trong BTC của cuộc thi → 409 CONFLICT; sửa điểm đã khóa → 409 SCORE_LOCKED; Admin gọi API sửa điểm → 404; bài chỉ có 1 Giám khảo → không cho chuyển JUDGING xong |
| QT10 | B08, J06, B09, G03, U10 | competition_results ở STAGED không lộ qua mọi API dành cho sinh viên/khách. Công bố chạy trong 1 transaction: chuyển PUBLISHED, gắn thành tích hồ sơ, ghi audit_logs và outbox_events (thông báo, chứng nhận); lỗi bất kỳ thì rollback. Hẹn giờ công bố là delayed job BullMQ. Bảng công khai chỉ trả AWARDED/ADVANCED. Khi áp dụng Hội đồng, API và Worker kiểm tra lại phê duyệt. Chỉ Chủ trì cuộc thi hoặc Chủ trì đơn vị được công bố, hẹn giờ hoặc hủy lịch; Cộng tác viên của cuộc thi lập được dự thảo. | Lưu dự thảo; công bố/hẹn giờ; API kết quả công khai và Lớp 2 | Sinh viên gọi kết quả khi STAGED → 404 RESULTS_NOT_PUBLISHED; giả lập lỗi ghi audit → toàn bộ rollback, vẫn STAGED; bảng công khai không chứa đội ELIMINATED; đội dừng bước không tự đăng lên Bảng tin; COLLABORATOR đúng cuộc thi gọi công bố → 403 FORBIDDEN; COLLABORATOR cuộc thi khác → 404 NOT_FOUND |
| QT11 | U11, A03, A04 | Mỗi tài khoản đã xác thực tính 1 báo cáo/nội dung (unique); đủ 3 báo cáo từ 3 tài khoản → nội dung AUTO_HIDDEN và lưu snapshot bằng chứng. Chế tài tăng dần WARNING → ANON_RESTRICT_7D → ACCOUNT_LOCK, mỗi quyết định ghi audit_logs và cho 1 lần khiếu nại. Xem danh tính sau bí danh bắt buộc lý do và ghi audit_logs. Biểu đồ trục và Thẻ tổng kết mặc định riêng tư. | Gửi báo cáo; xử lý hàng đợi; xem danh tính; xem hồ sơ người khác | Cùng tài khoản báo cáo 2 lần → 409; 2 báo cáo → chưa ẩn, 3 báo cáo → ẩn; khiếu nại lần 2 cùng quyết định → 409; xem danh tính không lý do → 400 VALIDATION_ERROR; người khác xem Thẻ tổng kết riêng tư → 404 |
| QT12 | G05, U04, B02, A04, N13 | consent_records lưu chấp thuận theo mục đích và phiên bản điều khoản; chặn thao tác cần dữ liệu khi chưa chấp thuận. Yêu cầu xuất/xóa ở data_requests do Worker xử lý; dữ liệu cần toàn vẹn tham chiếu được ẩn danh hóa (anonymized_at) thay vì xóa. FK RESTRICT trên cuộc thi/vòng/đơn vị khi còn dữ liệu. Worker dọn cả ba bảng tin nhắn theo purge_after = created_at + 90 ngày, bỏ qua tin có báo cáo OPEN/AUTO_HIDDEN; giữ metadata drop_rooms theo D15. Bằng chứng evidence_snapshot phải được ẩn danh hóa hoặc xóa nội dung chậm nhất 180 ngày sau resolved_at của RESOLVED_VIOLATION/RESOLVED_DISMISSED. Audit payload chỉ giữ ID/trạng thái cần thiết, loại token, OTP và toàn văn PII dư thừa trước khi ghi; không sửa audit bất biến. API-38 DELETE không xóa tệp thuộc manifest OFFICIAL/LINK_FIX (409 RESOURCE_IN_USE). | Đăng nhập lần đầu; xuất/xóa dữ liệu; xóa cuộc thi/vòng; tác vụ dọn dữ liệu hằng đêm | Xóa vòng đã có bài nộp → 409 RESOURCE_IN_USE; người chưa chấp thuận khai báo MSSV → 403 CONSENT_REQUIRED; xóa tài khoản → bảng điểm vẫn còn nhưng không còn họ tên; tin nhắn 91 ngày bị xóa trừ tin đang là bằng chứng; tệp thuộc manifest OFFICIAL/LINK_FIX → 409 RESOURCE_IN_USE; snapshot báo cáo đã kết thúc đủ 180 ngày phải được ẩn danh hóa hoặc xóa nội dung |
| QT13 | R01, R02, R08 | Chủ nhiệm là sinh viên (system_role = STUDENT). Chủ nhiệm và cộng sự phải có tài khoản ACTIVE đã có định danh trường (đồng bộ QT1). Một chủ nhiệm, một GVHD và một đơn vị khi gửi. Thành viên chỉ tham gia sau khi nhận lời mời riêng (ACCEPTED); lời mời còn PENDING hết hiệu lực (EXPIRED) khi gửi thuyết minh; người đã từ chối được mời lại sau 24 giờ. GVHD chỉ xem đề tài đã từng gửi, cán bộ đơn vị chỉ xem đề tài GVHD đã từng đồng ý. | Tạo, sửa, mời và xem | Tài khoản chưa định danh trường tạo đề tài → 403 STUDENT_IDENTITY_REQUIRED; tài khoản STAFF tạo đề tài → 403 FORBIDDEN; người ngoài đọc hồ sơ hoặc trả lời lời mời của người khác → 404 NOT_FOUND; trả lời lời mời EXPIRED hoặc mời lại trước 24 giờ → 409 CONFLICT. |
| QT14 | R03, R04, R05 | GVHD được chọn xác nhận trước đơn vị. Trả về DRAFT kèm lý do; gửi lại qua GVHD. | Gửi và xét duyệt | Đơn vị duyệt trước GVHD hoặc GVHD khác nhận hướng dẫn. |
| QT15 | R06, R07, R08 | Chỉ nộp tổng kết khi đang thực hiện. Chỉ cán bộ đơn vị chủ trì ghi kết luận và nhận xét khi chờ nghiệm thu. | Nộp và nghiệm thu | Nộp sớm, ghi kết luận hai lần hoặc cán bộ khác đơn vị. |
| QT16 | R09, R10 | Chỉ chuyển tên và tóm tắt. TO_COMPETITION chỉ cho đề tài đã nghiệm thu đạt (status = CLOSED và outcome = PASS), tạo đội bản nháp source = RESEARCH. TO_RESEARCH chặn đội WITHDRAWN, cho phép RECRUITING/ELIGIBLE dù đã hay chưa đạt giải. Thành viên mới nhận lời mời; kiểm quyền độc lập cho tệp, điểm, nhận xét và liên kết nguồn. | Tạo và mở bản nháp | Chuyển đề tài chưa nghiệm thu đạt hoặc đội WITHDRAWN → 409 CONFLICT; thành viên đích truy cập tệp nguồn khi chưa được cấp quyền → 404 NOT_FOUND. |
| QT17 | R09, R10 | Cùng nguồn và đích chỉ sinh một hồ sơ kể cả khi gửi đồng thời. Gửi lại trả về hồ sơ hiện có. | Giao dịch tạo bản nháp | Hai yêu cầu song song tạo hai hồ sơ hoặc hai liên kết. |

## 1.4. Vòng đời trạng thái

### 1.4.1. Vòng đời Đơn vị tổ chức (organizer_units.status)

| Hiện tại | Tiếp theo | Điều kiện | Ai thực hiện | QT |
|---|---|---|---|---|
| — (Khởi tạo) | PENDING | Người đại diện gửi hồ sơ đơn vị (B10) | Người đại diện | QT2 |
| PENDING | NEEDS_INFO | Quản trị viên yêu cầu bổ sung kèm lý do (A01) | Quản trị viên | QT2 |
| NEEDS_INFO | PENDING | Đơn vị bổ sung hồ sơ (B10) | Người đại diện | QT2 |
| PENDING | APPROVED | Quản trị viên phê duyệt; ghi audit_logs (A01) | Quản trị viên | QT2, QT12 |
| PENDING | REJECTED | Quản trị viên từ chối kèm lý do; ghi audit_logs | Quản trị viên | QT2 |

### 1.4.2. Vòng đời Cuộc thi (competitions.status)

| Hiện tại | Tiếp theo | Điều kiện | Ai thực hiện | QT |
|---|---|---|---|---|
| — (Khởi tạo) | DRAFT | BTC của đơn vị APPROVED tạo từ 1 trong 3 biểu mẫu (B01) | BTC | QT2 |
| DRAFT | PUBLISHED | Đủ vòng thi, 3–5 tiêu chí, quy mô đội, lịch Phiên ghép đội (B02) | BTC Chủ trì | QT2 |
| PUBLISHED | JUDGING | Vòng cuối đóng và mọi bài nộp đã có ≥ 2 Giám khảo (B07) | BTC | QT9 |
| JUDGING | RESULTS_STAGED | BTC lưu Kết quả Dự thảo (B08) | BTC | QT9, QT10 |
| RESULTS_STAGED | RESULTS_PUBLISHED | Công bố ngay hoặc đến giờ hẹn; 1 transaction (B09) | BTC / Hệ thống (hẹn giờ) | QT10 |
| RESULTS_PUBLISHED | ARCHIVED | BTC lưu trữ; không xóa khi còn dữ liệu tham chiếu | BTC | QT12 |

### 1.4.3. Vòng đời Đội thi (teams.status)

| Hiện tại | Tiếp theo | Điều kiện | Ai thực hiện | QT |
|---|---|---|---|---|
| — (Khởi tạo) | RECRUITING | Tạo đội trực tiếp (U05), từ phòng ghép đội (N04) hoặc từ liên hệ Bảng tin (N07) | Trưởng nhóm / Hệ thống | QT3 |
| RECRUITING | ELIGIBLE | Đủ sĩ số tối thiểu và số trường khác nhau | Hệ thống (khi thêm thành viên) | QT3 |
| ELIGIBLE | RECRUITING | Thành viên rời/bị loại làm đội không còn đạt điều kiện | Hệ thống | QT3 |
| RECRUITING / ELIGIBLE | WITHDRAWN | Trưởng nhóm rút đội trước khi nộp bài chính thức; trong cùng transaction đặt left_at cho toàn bộ thành viên đang hoạt động và giữ lịch sử | Trưởng nhóm | QT3 |

### 1.4.4. Vòng đời Bài nộp (submissions.status)

| Hiện tại | Tiếp theo | Điều kiện | Ai thực hiện | QT |
|---|---|---|---|---|
| — (Khởi tạo) | DRAFT | Thành viên bắt đầu soạn hồ sơ của vòng (U07) | Thành viên đội | QT7 |
| DRAFT | SUBMITTED | Trưởng nhóm nộp khi qua danh sách kiểm tra tiền nộp, trước hạn chót (U08) | Trưởng nhóm | QT3, QT7, QT8 |
| SUBMITTED | SUBMITTED | Trưởng nhóm nộp phiên bản mới trước hạn; phiên bản cuối được chấm | Trưởng nhóm | QT7 |
| SUBMITTED | LINK_FIX_REQUIRED | Kiểm tra lại trước chấm thấy liên kết không còn công khai; mở hạn sửa 24 giờ | Hệ thống | QT8 |
| LINK_FIX_REQUIRED | SUBMITTED | Đội sửa riêng liên kết lỗi trong 24 giờ | Trưởng nhóm | QT8 |
| SUBMITTED / LINK_FIX_REQUIRED | UNDER_REVIEW | Vòng chuyển JUDGING (quá hạn sửa thì chấm trên tài liệu còn truy cập được) | Hệ thống | QT8, QT9 |

### 1.4.5. Vòng đời Kết quả (competition_results.status)

| Hiện tại | Tiếp theo | Điều kiện | Ai thực hiện | QT |
|---|---|---|---|---|
| — (Khởi tạo) | STAGED | BTC tổng hợp điểm, chọn đạt giải/đi tiếp/dừng bước (B08) | BTC | QT9, QT10 |
| STAGED | STAGED | BTC sửa dự thảo, xem trước 2 lớp; sinh viên không thấy | BTC | QT10 |
| STAGED | PUBLISHED | Công bố nguyên tử; outbox gửi thông báo và chứng nhận (B09) | BTC / Hệ thống | QT10 |
| PUBLISHED | PUBLISHED (post_choice) | Đội dừng bước chọn POST_TO_FEED hoặc ARCHIVE_PRIVATE (U10) | Trưởng nhóm | QT10 |

### 1.4.6. Vòng đời Phiên ghép đội và phòng (drop_sessions.status, drop_rooms.status)

| Hiện tại | Tiếp theo | Điều kiện | Ai thực hiện | QT |
|---|---|---|---|---|
| — (Khởi tạo) | SCHEDULED | BTC đặt lịch theo cuộc thi; hoặc BTC/Admin mở phiên thử (is_trial) | BTC / Admin | QT4 |
| SCHEDULED | COLLECTING | Đến 20:00: nhận và xác nhận nhận định trong 2 phút | Hệ thống | QT4 |
| COLLECTING | MATCHING | Hết 2 phút: Worker ghép phòng trong 30 giây | Hệ thống | QT4 |
| MATCHING | POSTPONED | Không ghép được phòng nào; người đăng ký nhận cờ ưu tiên | Hệ thống | QT4 |
| MATCHING | DISCUSSING | Tạo phòng 1-1 và Đội–ứng viên; mở phòng 8 phút | Hệ thống | QT4 |
| DISCUSSING (phòng) | ENDED_EARLY | Một bên rời phòng quá 60 giây | Hệ thống | QT5 |
| DISCUSSING | CHOOSING | Hết 8 phút: mở lựa chọn 1,5 phút | Hệ thống | QT5 |
| CHOOSING | CLOSED | Hết 1,5 phút: tính outcome = lựa chọn thấp hơn; lập đội/thêm ứng viên/mở kênh 7 ngày | Hệ thống | QT3, QT5 |

### 1.4.7. Vòng đời Kênh trao đổi Bảng tin (feed_connections.status)

| Hiện tại | Tiếp theo | Điều kiện | Ai thực hiện | QT |
|---|---|---|---|---|
| — (Khởi tạo) | REQUESTED | Chủ bài hoặc người bình luận gửi yêu cầu Kết nối (N06) | Chủ bài / Người bình luận | QT6 |
| REQUESTED | REQUEST_EXPIRED | Bên nhận không trả lời trong 72 giờ (không báo từ chối) | Hệ thống | QT6 |
| REQUESTED | OPEN | Bên nhận chấp nhận; kênh mở 72 giờ | Bên nhận | QT6 |
| OPEN | REVEALED | Cả hai cùng chọn Xem danh tính (bất kỳ lúc nào); kênh vẫn mở tới hạn | Hai bên | QT5 |
| OPEN / REVEALED | CLOSED | Một bên rời kênh hoặc chặn bí danh | Một trong hai bên | QT6 |
| OPEN | EXPIRED | Hết 72 giờ; vẫn cho chọn Xem danh tính thêm 24 giờ | Hệ thống | QT6 |
| EXPIRED | REVEALED / CLOSED | Cả hai chọn trong 24 giờ thì REVEALED, quá hạn thì CLOSED | Hai bên / Hệ thống | QT5, QT6 |

### 1.4.8. Vòng đời Báo cáo vi phạm (moderation_reports.status)

| Hiện tại | Tiếp theo | Điều kiện | Ai thực hiện | QT |
|---|---|---|---|---|
| — (Khởi tạo) | OPEN | Tài khoản đã xác thực báo cáo nội dung (U11) | Sinh viên | QT11 |
| OPEN | AUTO_HIDDEN | Đủ 3 báo cáo từ 3 tài khoản; lưu snapshot bằng chứng | Hệ thống | QT11 |
| OPEN / AUTO_HIDDEN | RESOLVED_VIOLATION | Quản trị viên kết luận vi phạm, áp chế tài theo bậc (A03) | Quản trị viên | QT11, QT12 |
| OPEN / AUTO_HIDDEN | RESOLVED_DISMISSED | Quản trị viên bác báo cáo; nội dung hiện lại | Quản trị viên | QT11 |

### 1.4.9. Vòng đời đề tài NCKH (research_projects.status)

| Hiện tại | Tiếp theo | Điều kiện | Ai thực hiện | QT |
|---|---|---|---|---|
| — | DRAFT | Tạo mới hoặc chuyển từ dự án thi | Chủ nhiệm | QT13, QT16 |
| DRAFT | AWAITING_ADVISOR | Thuyết minh đầy đủ | Chủ nhiệm | QT14 |
| AWAITING_ADVISOR | AWAITING_UNIT | Đồng ý hướng dẫn | GVHD | QT14 |
| AWAITING_ADVISOR | DRAFT | Từ chối kèm lý do | GVHD | QT14 |
| AWAITING_UNIT | ACTIVE | Duyệt thuyết minh | Cán bộ đơn vị | QT14 |
| AWAITING_UNIT | DRAFT | Yêu cầu sửa kèm lý do | Cán bộ đơn vị | QT14 |
| ACTIVE | AWAITING_ACCEPTANCE | Nộp báo cáo tổng kết | Chủ nhiệm | QT15 |
| AWAITING_ACCEPTANCE | CLOSED | Ghi kết luận và nhận xét | Cán bộ đơn vị | QT15 |

