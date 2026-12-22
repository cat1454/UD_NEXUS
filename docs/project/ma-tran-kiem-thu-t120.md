# T-120 · Ma trận kiểm thử QT1–QT17

Mốc đối chiếu: `develop` tại `54799da`, ngày 22/12/2026. Các dòng ghi **(PR #356)** trích test luồng Phiên ghép đội của T-116, đã vào `develop` ở `53cb72a`. Quy tắc và ca vi phạm lấy từ [01 · Phân tích yêu cầu](../design/01-phan-tich-yeu-cau.md). Mỗi test dưới đây đã được đọc nội dung, không chỉ dựa vào tên.

Cách đọc: cột **Loại** là **Hợp lệ** hoặc **Vi phạm**. Cột **Test** ghi đường dẫn tệp rồi tên test đúng như trong mã, tìm lại bằng `rg -F "<tên test>" <tệp>`. Test có `(mới)` được thêm trong T-120.

## Tóm tắt

| Quy tắc | Hợp lệ | Vi phạm | Còn thiếu |
|---|---|---|---|
| QT1–QT11, QT13 | Có | Có | — |
| QT12 | Có | Có | Dọn `evidence_snapshot` sau 180 ngày (chưa có task) |
| QT14 | Có | Có | API-141 duyệt tại đơn vị (T-156) |
| QT15 | Ở máy trạng thái và CSDL | Ở máy trạng thái và CSDL | API nộp tổng kết, nghiệm thu, kiểm đúng đơn vị (T-158, T-159) |
| QT16 | Có, chiều đề tài sang đội | Có, chiều đề tài sang đội | Chiều đội sang đề tài (T-162); quyền mở tệp nguồn (T-166) |
| QT17 | Có | Có | Gửi lại ở chiều đội sang đề tài (T-162) |

Mỗi QT đã có ít nhất một ca hợp lệ và một ca vi phạm. Riêng QT15 mới có ở máy trạng thái và ràng buộc CSDL, vì API chưa có trên `develop`.

## QT1 · Định danh sinh viên và trạng thái tài khoản

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | Email Google Workspace đúng tên miền được `DOMAIN_VERIFIED` | `apps/web/lib/auth/auth.integration.test.ts` › `email Google Workspace đúng tên miền: DOMAIN_VERIFIED, gắn trường và school_email` |
| Vi phạm | `email_verified = false` không được cấp huy hiệu | `apps/web/lib/auth/auth.integration.test.ts` › `email_verified = false dù đúng tên miền: trả 400, tài khoản cũ vẫn UNVERIFIED, không tạo phiên` |
| Vi phạm | Chưa định danh mà lập đội → 403 `STUDENT_IDENTITY_REQUIRED` | `apps/web/lib/teams/teams.integration.test.ts` › `kiểm tra QT1, vai trò, phiên và CSRF: 401, 403 CSRF/SUSPENDED/FORBIDDEN/STUDENT_IDENTITY_REQUIRED` |
| Vi phạm | Một `school_email` cho tài khoản thứ hai → 409 `SCHOOL_EMAIL_TAKEN` | `apps/web/lib/me/school-email.integration.test.ts` › `trả 409 SCHOOL_EMAIL_TAKEN ở verify-otp nếu tài khoản khác kịp xác minh trước` |
| Vi phạm | Sai OTP 5 lần → 400 `OTP_MAX_ATTEMPTS` | `apps/web/lib/me/school-email.integration.test.ts` › `hủy mã sau 5 lần nhập sai (OTP_MAX_ATTEMPTS) và từ chối mã đã hết hạn` |
| Vi phạm | Khóa tài khoản thu hồi mọi phiên | `apps/web/lib/auth/session.integration.test.ts` › `đặt SUSPENDED và thu hồi ngay mọi phiên đang mở; phiên đã đăng xuất giữ lý do cũ` |
| Vi phạm | Bị hạn chế ẩn danh mà đăng bài, bình luận → 403 | `apps/web/lib/feed/feed.integration.test.ts` › `rejects restricted accounts and filtered text, and recovers after the restriction ends` |

## QT2 · Đơn vị tổ chức

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | Thành viên đơn vị `APPROVED` tạo được cuộc thi | `apps/web/lib/organizer/competitions/handlers.integration.test.ts` › `creates DRAFT, rounds, rubric, and paired schedules for %s` |
| Vi phạm | Đơn vị `PENDING` tạo cuộc thi → 403 `UNIT_NOT_APPROVED` | `apps/web/lib/business-rules.integration.test.ts` › `đơn vị PENDING tạo cuộc thi: 403 UNIT_NOT_APPROVED, không ghi cuộc thi` (mới) |
| Vi phạm | BTC đơn vị A sửa cuộc thi đơn vị B → 404 | `apps/web/lib/business-rules.integration.test.ts` › `BTC đơn vị A sửa cuộc thi của đơn vị B: 404 NOT_FOUND; BTC đơn vị B sửa được` (mới) |
| Vi phạm | `COLLABORATOR` mời thành viên → 403 `FORBIDDEN` | `apps/web/lib/invitations/organizer.integration.test.ts` › `rejects a valid collaborator request without creating an invitation or delivery event` |

## QT3 · Sĩ số và liên trường

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | Đủ sĩ số, đủ trường → `ELIGIBLE` | `packages/core/src/team/eligibility.test.ts` › `đủ sĩ số tối thiểu và đủ trường → ELIGIBLE, vẫn còn chỗ` |
| Vi phạm | Ba người cùng một trường → `RECRUITING` | `packages/core/src/team/eligibility.test.ts` › `đủ sĩ số nhưng thiếu trường (3 người cùng 1 trường khi minUniversities = 2) → RECRUITING` |
| Vi phạm | Đội cùng trường nộp bài → 409 `INTER_SCHOOL_REQUIRED` | `apps/web/lib/submissions/submissions.integration.test.ts` › `kiểm tra QT3, tệp đang quét và liên kết riêng tư, lưu kết quả và không chốt bản lỗi` |
| Vi phạm | Gia nhập đội đã đủ người → 409 `TEAM_FULL` | `apps/web/lib/teams/join.integration.test.ts` › `chặn TEAM_FULL và ALREADY_IN_TEAM trên cả API-24 và API-25` |

## QT4 · Đăng ký và ghép phòng

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | Nhận định hợp lệ được xác nhận trong 2 phút đầu | `apps/web/lib/drop/registration.integration.test.ts` › `xác nhận trong 2 phút đầu với nhận định hợp lệ thì ghi confirmedAt` |
| Hợp lệ | Trưởng nhóm đăng ký đội | `apps/web/lib/drop/registration.integration.test.ts` › `Trưởng nhóm đăng ký đội đang tìm người` |
| Hợp lệ | Cùng hạt giống cho cùng kết quả | `packages/core/src/drop/matching.test.ts` › `TC-05: cùng hạt giống cho cùng kết quả với mọi thứ tự đầu vào; hạt giống khác chỉ đổi phá hòa` |
| Hợp lệ | Số người lẻ, một người nhận cờ ưu tiên | `packages/core/src/drop/matching.test.ts` › `TC-06: số người lẻ, người còn lại nhận cờ ưu tiên; người có ưu tiên được ghép trước` |
| Vi phạm | Nhận định quá ngắn → lưu `REJECTED` kèm lý do | `apps/web/lib/drop/registration.integration.test.ts` › `lưu bản nháp REJECTED kèm lý do, không xác nhận (TC-01 bước 1)` |
| Vi phạm | Xác nhận khi `REJECTED` → 422 `STATEMENT_REJECTED` | `apps/web/lib/drop/registration.integration.test.ts` › `xác nhận khi nhận định REJECTED trả 422 nhưng vẫn lưu bản đăng ký` |
| Vi phạm | Chép nguyên đề → `COPIED_PROMPT` | `packages/core/src/drop/statement-filter.test.ts` › `chép nguyên đề` |
| Vi phạm | Thành viên thường đăng ký đội → 403 `NOT_TEAM_LEADER` | `apps/web/lib/drop/registration.integration.test.ts` › `thành viên thường đăng ký đội trả 403 NOT_TEAM_LEADER` |
| Vi phạm | Đội đủ người đăng ký → `TEAM_FULL` | `apps/web/lib/drop/registration.integration.test.ts` › `đội đã đủ max_team_size trả 409 TEAM_FULL` |
| Vi phạm | Rút chấp thuận → 403; lọc, thiếu xác nhận hoặc quá hạn → không ghép; chỉ người hợp lệ có ưu tiên | `packages/drop-e2e/drop-session.test.ts` › `E · hủy, lọc, thiếu xác nhận và quá hạn → POSTPONED, chỉ ưu tiên người hợp lệ` (PR #356) |

## QT5 · Bí danh và mở danh tính

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | Hai bên cùng `REVEAL` → lập đội, thấy họ tên và trường | `apps/web/lib/drop/choice.integration.test.ts` › `hết giờ: chốt thay Worker một lần, báo Realtime một lần, REVEAL + REVEAL lộ họ tên và trường` |
| Vi phạm | `REVEAL` và `SAVE_CONNECTION` → không lộ danh tính | `apps/web/lib/drop/choice.integration.test.ts` › `REVEAL + SAVE_CONNECTION: CONNECTION_SAVED, không có revealedMembers, không có đội` |
| Vi phạm | API phòng không được trả danh tính | `apps/web/lib/drop/room.integration.test.ts` › `không lộ họ tên, email, trường, mã người dùng hay tên đội ở bất kỳ góc nhìn nào (QT5)` |
| Hợp lệ, Vi phạm | Trọn luồng cả hai loại phòng: danh tính chỉ lộ khi cả hai chọn `REVEAL` và đội còn chỗ | `packages/drop-e2e/drop-session.test.ts` › `%s · %s · REVEAL + %s → %s` (PR #356) |
| Hợp lệ, Vi phạm | Bảng tin: một bên chọn thì chưa lộ, cả hai chọn mới lộ | `apps/web/lib/feed/connections.integration.test.ts` › `requires mutual consent, supports withdrawal, keeps WS-16 anonymous and enforces privacy` |

## QT6 · Kết nối trên Bảng tin

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | Bên nhận chấp nhận, kênh mở 72 giờ | `apps/web/lib/feed/connections.integration.test.ts` › `opens a 72-hour channel only for the receiving side and is safe to repeat` |
| Vi phạm | Người ngoài bình luận gửi yêu cầu → 403 | `apps/web/lib/feed/connections.integration.test.ts` › `only lets the two parties of the comment send a request` |
| Vi phạm | Yêu cầu thứ hai cùng cặp → 409 `CONNECTION_REQUEST_EXISTS` | `apps/web/lib/feed/connections.integration.test.ts` › `rejects a second request for the same pair from either side, even concurrently` |
| Vi phạm | Kênh thứ 6 → 409 `CONNECTION_LIMIT_REACHED` | `apps/web/lib/feed/connections.integration.test.ts` › `caps a post at five channels, including simultaneous accepts` |
| Vi phạm | Gửi tin sau hạn → 409 `CONNECTION_NOT_OPEN` | `apps/web/lib/feed/connections.integration.test.ts` › `expires requests and channels by the clock and frees the slot` |

## QT7 · Nộp bài và gia hạn

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | Trưởng nhóm nộp và nộp lại trước hạn | `apps/web/lib/submissions/submissions.integration.test.ts` › `nộp và nộp lại với manifest bất biến, phân bổ sau LOCAL_RECOVERY và replay cả sau hạn` |
| Hợp lệ | BTC gia hạn đúng 24 giờ | `apps/web/lib/rounds/extension.integration.test.ts` › `BTC của đơn vị gia hạn đúng 24 giờ: cập nhật hạn, audit và NOTIFY cho mọi thành viên còn trong đội` |
| Vi phạm | Thành viên thường nộp → 403 `NOT_TEAM_LEADER` | `apps/web/lib/submissions/submissions.integration.test.ts` › `giới hạn phạm vi đội, yêu cầu CSRF và Idempotency-Key, trả 403 cho thành viên thường` |
| Vi phạm | Nộp sau hạn → 409 `DEADLINE_PASSED` | `apps/web/lib/submissions/submissions.integration.test.ts` › `nộp và nộp lại với manifest bất biến, phân bổ sau LOCAL_RECOVERY và replay cả sau hạn` |
| Vi phạm | Hai người sửa cùng trường → 423 `FIELD_LOCKED` | `apps/web/lib/submissions/submissions.integration.test.ts` › `API-30 & API-31: khóa trường Redis 60s, gia hạn, 423 FIELD_LOCKED (cả ở API-29 & đồng thời), nhả khóa và tự hết hạn TTL` |
| Vi phạm | Gia hạn lần hai → 409 `EXTENSION_ALREADY_USED` | `apps/web/lib/rounds/extension.integration.test.ts` › `lần gia hạn thứ hai trả 409 EXTENSION_ALREADY_USED và giữ nguyên hạn` |

## QT8 · Kiểm tra liên kết

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | URL công khai → `PUBLIC_OK`, ghim đúng IP | `packages/core/src/submission/link-check.test.ts` › `kiểm tra thành công URL công khai và truyền pinnedIp vào transport` |
| Vi phạm | `http://`, tên miền lạ, IP nội bộ → `BLOCKED_DOMAIN` | `packages/core/src/submission/link-check.test.ts` › `từ chối URL %s với failureReason %s` |
| Vi phạm | API trả 400 `LINK_DOMAIN_NOT_ALLOWED` | `apps/web/lib/submissions/submissions.integration.test.ts` › `giữ nguyên bản chính thức khi URL thay thế riêng tư hoặc tên miền bị chặn` |
| Vi phạm | Tên miền trỏ về 169.254.169.254 | `packages/link-check/src/transport.test.ts` › `chặn IP nội bộ và metadata 169.254.169.254 trước khi mở kết nối httpsRequest` |
| Vi phạm | Chuyển hướng sang tên miền lạ | `packages/core/src/submission/link-check.test.ts` › `chặn redirect tới domain ngoài allowlist hoặc giao thức không an toàn` |
| Vi phạm | Drive riêng tư → `PRIVATE` | `packages/core/src/submission/link-check.test.ts` › `nhận diện Google Drive yêu cầu đăng nhập (redirect accounts.google.com hoặc HTTP 200 HTML)` |

## QT9 · Phân công và chấm điểm

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | Phân công tự động hai Giám khảo hợp lệ | `apps/web/lib/judging/judging-writes.integration.test.ts` › `API-98 AUTO assigns two eligible judges and keeps identical retry idempotent` |
| Vi phạm | Giám khảo có COI → 409 `COI_CONFLICT` | `apps/web/lib/judging/judging-writes.integration.test.ts` › `API-98 MANUAL returns COI_CONFLICT for a declared team conflict` |
| Vi phạm | Cố vấn của đội chấm đội đó → 409 `COI_CONFLICT` | `apps/web/lib/judging/link-fix-assignment.integration.test.ts` › `API-98 giữ nguyên các kiểm tra phạm vi, DRAFT, COI, cố vấn, FACULTY_REVIEW_PENDING, điều kiện giám khảo, hạn chấm và tối thiểu 2 người trên bài LINK_FIX_REQUIRED` |
| Vi phạm | Sửa điểm đã khóa → 409 `SCORE_LOCKED` | `apps/web/lib/judging/judging-writes.integration.test.ts` › `API-112 rejects PUT after locking with SCORE_LOCKED and leaves all persisted scores unchanged` |
| Vi phạm | Admin sửa điểm → 404 | `apps/web/lib/judging/judging-writes.integration.test.ts` › `API-112 and API-113 deny an Admin even for their own assignment without changing scores` |
| Hợp lệ, Vi phạm | Một Giám khảo thì không mở chấm được, đủ hai người thì mở được | `apps/web/lib/business-rules.integration.test.ts` › `bài chỉ có 1 Giám khảo thì không mở chấm được; đủ 2 người thì mở được` (mới) |

## QT10 · Công bố kết quả

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | Công bố đủ hai lớp, không tự đăng Bảng tin | `packages/results-publisher/src/publish.integration.test.ts` › `chuyển cả Lớp 1 và Lớp 2, ghi mốc vòng, audit và một thông báo mỗi đội` |
| Vi phạm | Xem khi `STAGED` → 404 `RESULTS_NOT_PUBLISHED` | `apps/web/lib/results/public-handler.integration.test.ts` › `STAGED trả 404 RESULTS_NOT_PUBLISHED, không cache, không lộ đội` |
| Vi phạm | Lỗi khi ghi → rollback, vẫn `STAGED` | `packages/results-publisher/src/publish.integration.test.ts` › `lỗi ở bước $name hoàn tác mọi bảng và giữ STAGED` |
| Vi phạm | Bảng công khai không có đội `ELIMINATED` | `apps/web/lib/results/public-handler.integration.test.ts` › `chỉ AWARDED/ADVANCED, không đội ELIMINATED, không điểm hay thứ hạng` |

## QT11 · Kiểm duyệt và riêng tư

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ, Vi phạm | Báo cáo trùng bị loại; 2 báo cáo chưa ẩn, 3 báo cáo thì ẩn | `packages/db/src/moderation-reports.integration.test.ts` › `%s saves snapshot, rejects duplicate and hides at three verified reports` |
| Hợp lệ, Vi phạm | Chế tài tăng dần; nhảy bậc → 409 | `apps/web/lib/moderation/moderation.integration.test.ts` › `enforces the sanction ladder, skips accepted appeals, and saturates at ACCOUNT_LOCK` |
| Hợp lệ, Vi phạm | Khiếu nại lần đầu được nhận, lần hai → 409 | `apps/web/lib/sanctions/sanctions.integration.test.ts` › `allows the owner to appeal once and hides a different user's sanction as NOT_FOUND` |
| Hợp lệ | Xem danh tính có lý do, ghi audit | `apps/web/lib/moderation/identity-reveal-handler.test.ts` › `yêu cầu reason, ghi IDENTITY_VIEWED trước khi trả danh tính` |
| Vi phạm | Xem danh tính không lý do → 400 `VALIDATION_ERROR` | `apps/web/lib/moderation/identity-reveal-handler.test.ts` › `từ chối reason rỗng và không đọc danh tính` |
| Hợp lệ, Vi phạm | Thẻ tổng kết của người khác → 404, thẻ vẫn riêng tư | `apps/web/lib/business-rules.integration.test.ts` › `người khác đổi quyền xem thẻ nhận 404 và thẻ vẫn riêng tư; chủ thẻ đổi được` (mới) |

`develop` chưa có API để xem Thẻ tổng kết của người khác, nên ca trên kiểm ở API-12 (đổi quyền xem).

## QT12 · Chấp thuận và dữ liệu cá nhân

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | Ghi chấp thuận theo từng mục đích | `apps/web/lib/auth/auth.integration.test.ts` › `ghi consent_records theo từng mục đích và trả 201` |
| Vi phạm | Chưa chấp thuận mà khai MSSV → 403 `CONSENT_REQUIRED` | `apps/web/lib/me/school-email.integration.test.ts` › `trả 403 CONSENT_REQUIRED khi mới đồng ý CORE_PROCESSING nhưng chưa đồng ý STUDENT_CODE` |
| Vi phạm | Xóa vòng đã có bài nộp → 409 `RESOURCE_IN_USE` | `apps/web/lib/organizer/competitions/handlers.integration.test.ts` › `returns RESOURCE_IN_USE and preserves a %s round with a submission` |
| Vi phạm | Xóa tệp thuộc manifest `OFFICIAL`/`LINK_FIX` → 409 | `apps/web/lib/submissions/submissions.integration.test.ts` › `T-058: chặn nộp khi PENDING, giữ cả manifest cũ và chỉ cho BTC/Giám khảo tải bản hiện hành` (chỉ chạy khi có MinIO, đặt `T083_TEST_S3_ENDPOINT`) |
| Hợp lệ | Tin nhắn có hạn dọn đúng 90 ngày | `apps/realtime/src/drop/room.integration.test.ts` › `phát tin đã cắt khoảng trắng tới cả phòng, lưu kèm hạn xóa 90 ngày` |
| Hợp lệ | Dọn tin tới hạn | `apps/worker/src/retention/purge-jobs.integration.test.ts` › `xóa tin đúng lúc tới hạn, giữ tin chưa tới hạn` |
| Vi phạm | Không dọn tin đang là bằng chứng | `apps/worker/src/retention/purge-jobs.integration.test.ts` › `giữ tin có báo cáo OPEN hoặc AUTO_HIDDEN, xóa khi mọi báo cáo đã kết luận` |
| Hợp lệ | Xóa tài khoản: bảng điểm còn, họ tên không còn | `apps/worker/src/data-requests/deletion-jobs.integration.test.ts` › `bảng điểm còn nguyên nhưng không còn họ tên` |
| Vi phạm | Trưởng nhóm của đội còn thành viên không xóa được tài khoản | `apps/worker/src/data-requests/deletion-jobs.integration.test.ts` › `Trưởng nhóm của đội còn thành viên: từ chối và không đổi gì; công bố kết quả rồi thì xóa được` |
| **Thiếu** | Bản chụp của báo cáo đã kết thúc được dọn sau 180 ngày | Chưa có mã và chưa có task |

## QT13 · Tạo đề tài và mời cộng sự

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | Sinh viên đã định danh tạo `DRAFT` | `apps/web/lib/research/draft.integration.test.ts` › `tạo đúng một DRAFT với chủ nhiệm lấy từ phiên rồi lưu và xóa từng trường` |
| Vi phạm | STAFF hoặc sinh viên chưa định danh tạo đề tài → 403 | `apps/web/lib/research/draft.integration.test.ts` › `NCKH-TC-01 kiểm vai trò trước định danh và không ghi khi thiếu quyền` |
| Vi phạm | Người ngoài sửa hồ sơ → 404 | `apps/web/lib/research/draft.integration.test.ts` › `404 cho người ngoài, cộng sự và GVHD ngay cả khi JSON hỏng` |
| Hợp lệ, Vi phạm | Người được mời chấp nhận; người khác trả lời hộ → 404 | `apps/web/lib/research/invitations.integration.test.ts` › `NCKH-TC-02: chủ nhiệm mời B → B thấy ở API-149 → C gọi API-138 bị 404 → B chấp nhận → thành ACCEPTED` |
| Vi phạm | Mời lại trước 24 giờ → 409 | `apps/web/lib/research/invitations.integration.test.ts` › `NCKH-TC-04: từ chối → sau 1 giờ bị 409 kèm details.availableAt & ẩn ở API-148 → sau 24 giờ mời lại dùng cùng inviteId` |

Quyền đọc hồ sơ (R08) thuộc T-159.

## QT14 · GVHD xác nhận trước đơn vị

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | GVHD đồng ý → `AWAITING_UNIT` | `apps/web/lib/research/workflow.integration.test.ts` › `GVHD đồng ý chuyển AWAITING_ADVISOR → AWAITING_UNIT và ghi 1 dòng research_decisions` |
| Hợp lệ | GVHD trả về `DRAFT` kèm lý do | `apps/web/lib/research/workflow.integration.test.ts` › `GVHD trả bản nháp chuyển AWAITING_ADVISOR → DRAFT, lưu lý do và bảo toàn toàn bộ thuyết minh` |
| Vi phạm | GVHD khác nhận hướng dẫn → 404 | `apps/web/lib/research/workflow.integration.test.ts` › `NCKH-TC-08(a) và thứ tự kiểm phạm vi trước đầu vào: GVHD khác, chủ nhiệm và đề tài chưa gửi nhận 404` |
| Vi phạm | Đơn vị duyệt trước GVHD → 409 (hàm thuần, hành động `unitApprove`) | `packages/core/src/research/state-machine.test.ts` › `chặn %s từ trạng thái %s bằng 409 CONFLICT` |
| **Thiếu** | API-141: duyệt trước GVHD, cán bộ sai đơn vị | T-156 |

## QT15 · Nộp tổng kết và nghiệm thu

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | `ACTIVE` → `AWAITING_ACCEPTANCE` → `CLOSED` (hàm thuần) | `packages/core/src/research/state-machine.test.ts` › `cho phép cạnh hợp lệ %s --(%s)--> %s` |
| Vi phạm | Nộp sớm, ghi kết luận lần hai → 409 (hàm thuần) | `packages/core/src/research/state-machine.test.ts` › `chặn %s từ trạng thái %s bằng 409 CONFLICT` |
| Hợp lệ | Lưu báo cáo tổng kết của đề tài | `packages/db/src/research-reports.integration.test.ts` › `lưu báo cáo với UUIDv7, thời điểm nộp và đọc được từ đề tài` |
| Vi phạm | Báo cáo thứ hai của cùng đề tài bị chặn ở CSDL | `packages/db/src/research-reports.integration.test.ts` › `chặn báo cáo thứ hai của cùng đề tài` |
| Vi phạm | Kết luận thứ hai bị chặn ở CSDL | `packages/db/src/research-reports.integration.test.ts` › `chặn kết luận thứ hai dù kết quả khác` |
| **Thiếu** | API nộp tổng kết và ghi nghiệm thu; cán bộ khác đơn vị bị chặn | T-158 |

## QT16 · Chuyển Lab-to-Market

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | Đề tài `CLOSED` và `PASS` tạo đội nháp, chỉ mang tên và tóm tắt | `apps/web/lib/research/competition-drafts.integration.test.ts` › `chỉ chép tên và tóm tắt, chủ nhiệm là Trưởng nhóm duy nhất` |
| Vi phạm | Đề tài chưa nghiệm thu đạt → 409 | `apps/web/lib/research/competition-drafts.integration.test.ts` › `NCKH-TC-13: từ chối đề tài $status, kết luận $outcome` |
| **Thiếu** | Hợp lệ: đội `RECRUITING`/`ELIGIBLE` tạo đề cương `DRAFT` | T-162 |
| **Thiếu** | Vi phạm: đội `WITHDRAWN` → 409 | T-162 |
| **Thiếu** | Vi phạm: thành viên đích mở tệp nguồn khi chưa có quyền → 404 | T-166 |

Tầng CSDL đã chặn liên kết sai cuộc thi hoặc sai chiều (`packages/db/src/research-links.integration.test.ts`). Các test đó không kiểm trạng thái nguồn nên không được tính là ca của QT16.

## QT17 · Một nguồn, một đích

| Loại | Ca | Test |
|---|---|---|
| Hợp lệ | Cùng đề tài sang cuộc thi khác vẫn tạo được liên kết | `packages/db/src/research-links.integration.test.ts` › `TO_COMPETITION: chặn đội thứ hai cho cùng đề tài và cuộc thi, cho phép cuộc thi khác` |
| Vi phạm | Hai yêu cầu song song từ đề tài sang cuộc thi | `packages/db/src/research-links.integration.test.ts` › `hai giao dịch TO_COMPETITION song song: chỉ một đội và một liên kết được giữ` |
| Vi phạm | Hai yêu cầu song song từ đội sang đề tài | `packages/db/src/research-links.integration.test.ts` › `hai giao dịch TO_RESEARCH song song: chỉ một đề tài và một liên kết được giữ` |
| Hợp lệ | Gửi lại từ đề tài trả về đội đã có | `apps/web/lib/research/competition-drafts.integration.test.ts` › `gửi lại trả đội cũ, kể cả khi cuộc thi đã hết hạn đăng ký` |
| Vi phạm | Hai yêu cầu API song song chỉ tạo một đội | `apps/web/lib/research/competition-drafts.integration.test.ts` › `NCKH-TC-17: hai yêu cầu song song chỉ tạo một đội` |
| **Thiếu** | Gửi lại từ đội trả về đề tài đã có | T-162 |

## Việc cần theo dõi

1. **T-162** bổ sung ca của QT16, QT17 ở chiều đội sang đề tài rồi cập nhật ma trận này.
2. **T-156, T-158, T-159 và T-166** thay các dòng **Thiếu** bằng test thật khi hoàn thành.
3. **Dọn `evidence_snapshot` sau 180 ngày** có trong QT12 và `CONTRACT.md` nhưng chưa có task. Nhóm cần quyết định làm trước demo hay hoãn.
