# Quy ước chung cho bộ thiết kế (dùng chung cho Tab 2 API, Tab 3 CSDL, Tab 5 UI)

Nguồn yêu cầu: `UD_NEXUS_Dac-ta-de-tai.xlsx` (v1.1). Mã chức năng (G01…N16, R01…R10) và mã quy tắc (QT1–QT17) lấy nguyên từ đặc tả, không đặt lại.
Hệ thống KHÔNG dùng AI/LLM. Phiên ghép đội chỉ có phòng 1-1 và Đội–ứng viên. Bảng tin: chủ bài hoặc người bình luận gửi yêu cầu Kết nối, bên kia chấp nhận thì mở kênh 72 giờ, mỗi bên chọn Xem danh tính bất kỳ lúc nào (hạn chót 24 giờ sau khi kênh hết hạn).

## Quy ước đặt tên
- CSDL PostgreSQL: bảng và cột `snake_case`, số nhiều cho tên bảng, khóa chính `id UUID` sinh theo chuẩn **UUIDv7** (riêng bảng nối dùng khóa ghép `UUID`, bảng nội bộ `audit_logs` giữ `id BIGSERIAL` cho chuỗi băm), thời gian `TIMESTAMPTZ` lưu UTC, trạng thái dùng `VARCHAR(n)` + `CHECK (... IN (...))` với giá trị VIẾT_HOA.
- API JSON: `camelCase`. Tiền tố `/api/v1`. Sự kiện Socket.IO: `snake_case`.
- Mã endpoint: `API-01`, `API-02`… Mã sự kiện realtime: `WS-01`… Mã màn hình: `SC-01`…

## Danh sách 67 bảng (tên cố định — API và UI phải dùng đúng tên này)
universities, email_domains, users, auth_sessions, consent_records, data_requests, staff_role_requests,
organizer_units, organizer_members, competition_organizers, invitations,
competitions, rounds, rubric_criteria,
teams, team_members, team_recruitments, team_applications, research_projects, research_members, research_decisions,
research_reports, research_acceptances, research_competition_links, research_topics, research_topic_applications,
submissions, submission_versions, submission_links, submission_files,
judge_assignments, judge_conflicts, judge_faculty_reviews, scores, score_items, competition_results,
mentor_slots, mentor_bookings, mentor_feedbacks,
drop_sessions, drop_registrations, drop_rooms, drop_participants, drop_messages, drop_reveal_choices,
saved_connections, saved_connection_messages, saved_connection_reads, takeaway_cards, pbl_projects,
feed_posts, feed_aliases, feed_comments, feed_reactions, feed_post_hides, feed_connections, feed_connection_messages, feed_connection_reads,
moderation_reports, sanctions, appeals, alias_blocks,
audit_logs, notifications, notification_preferences, push_subscriptions, outbox_events

Khóa chỉnh sửa theo trường (QT7), mã OTP 6 số xác minh email trường (khóa `verify_email:{userId}`, lưu hash với TTL 10 phút, tối đa 5 lần sai — ADR-15), khóa chống gửi trùng HTTP (`Idempotency-Key`, khóa `idem:{userId}:{method}:{path}:{key}`, biên nhận thành công TTL 24 giờ) và khóa chống gửi trùng ngắn hạn best-effort cho tin nhắn REST/Socket.IO (`clientMsgId`, khóa `msg_idem:{userId}:{channelId}:{clientMsgId}`, TTL 24 giờ — chỉ chống bấm đúp/thử lại trong cửa sổ TTL, không thay thế ràng buộc UNIQUE bền vững nếu cần chống trùng tuyệt đối qua Redis restart/eviction) lưu trong Redis, KHÔNG tạo bảng riêng trong PostgreSQL. API-35 giới hạn khóa đang xử lý trong 60 giây. Phiên đăng nhập lưu ở bảng `auth_sessions`.

## Giá trị trạng thái (enum) cố định
- users.account_status: ACTIVE, ANON_RESTRICTED, SUSPENDED · users.verification_status: DOMAIN_VERIFIED, UNVERIFIED, MANUALLY_VERIFIED · users.system_role: STUDENT, STAFF, ADMIN · users.auth_provider: GOOGLE, MICROSOFT (vai trò BTC theo đơn vị nằm ở organizer_members; Giám khảo/Cố vấn theo cuộc thi là lời mời JUDGE/MENTOR đã ACCEPTED, rút bằng REVOKED theo D21; quyền trên từng bài/đội xét thêm judge_assignments, mentor_bookings)
- auth_sessions.revoked_reason: LOGOUT, ACCOUNT_LOCKED, EXPIRED, ADMIN · consent_records.purpose: CORE_PROCESSING, STUDENT_CODE, CHAT_HISTORY
- email_domains.account_type: STUDENT, STAFF · email_domains.provider: GOOGLE, MICROSOFT
- organizer_units.unit_type: CLUB, YOUTH_UNION, STUDENT_ASSOCIATION, FACULTY, UNIVERSITY, YOUTH_UNION_BRANCH, STUDENT_ASSOC_BRANCH, EQUIVALENT_UNIT · organizer_units.status: PENDING, NEEDS_INFO, APPROVED, REJECTED · organizer_members.role, competition_organizers.role: LEAD, COLLABORATOR
- invitations.kind: JUDGE, MENTOR, ORGANIZER_MEMBER, COMPETITION_STAFF · invitations.member_role: LEAD, COLLABORATOR · invitations.status: PENDING, ACCEPTED, EXPIRED, REVOKED
- invitations.coi_declared_at chỉ đánh dấu JUDGE đã gửi khai báo COI; API-97 lấy `coiDeclared` từ timestamp này, không suy diễn từ số dòng `judge_conflicts`.
- QT9 theo quyết định #61: API-97 trả `conflictFaculties` và `facultyReviews[{teamId,status,reviewedAt,reviewedById,reason,evidence,reviewedMemberCount}]`; với khai báo khoa, mọi đội trong cuộc thi mặc định `PENDING_REVIEW` đến khi có kết quả xác nhận của BTC. Không suy khoa từ email, tên trường, tên đội hay chuỗi tự khai. Một thành viên hiện tại đúng khoa đã khai báo làm cả đội có COI; thiếu dữ liệu hoặc không rõ trường/khoa vẫn chờ, chỉ kết luận không trùng sau khi rà soát đủ thành viên hoạt động. API-170 `PUT /organizer/competitions/{competitionId}/judges/{judgeId}/teams/{teamId}/faculty-review` nhận `status`, `reason`, `evidence`, `reviewedMemberIds`; chỉ BTC LEAD/COLLABORATOR còn hiệu lực của cuộc thi được xác nhận. Lưu lịch sử append-only, reviewer/time, version khai báo khoa và snapshot membership IDs; CLEARED bắt buộc kiểm đủ roster. Xác nhận lỗi thời khi tập khai báo khoa đổi hoặc roster đổi/rời rồi gia nhập lại. `CONFLICT` thay phân công ASSIGNED/IN_PROGRESS thành REPLACED, giữ assignment/score history và không sửa LOCKED; audit và NOTIFY cùng transaction. AUTO bỏ qua pending/conflict, MANUAL và replace chặn pending bằng 409 CONFLICT kèm `FACULTY_REVIEW_PENDING`, true conflict trả 409 COI_CONFLICT. Các luồng COI, roster, assignment, score và booking cố vấn dùng lock competition chung trước khi đọc/ghi eligibility. Thông báo dẫn tới SC-28 `/organizer/competitions/{competitionId}/judges`.
- Nguồn mentor history cho QT9 là `mentor_bookings` join `mentor_slots`: BOOKED và DONE chặn phân công kể cả invitation MENTOR đã REVOKED; CANCELLED không chặn. T-062 bổ sung schema tối thiểu và reader này; booking writer của API-43/API-94 phải dùng cùng lock competition ở task cố vấn để không race với phân công. Không coi thiếu bảng/nguồn là không COI.
- competitions.template: HACKATHON_48H, STARTUP_3_ROUNDS, DIGITAL_TRANSFORMATION · competitions.status: DRAFT, PUBLISHED, JUDGING, RESULTS_STAGED, RESULTS_PUBLISHED, ARCHIVED
- rounds.status: UPCOMING, OPEN, CLOSED, JUDGING, DONE
- teams.status: RECRUITING, ELIGIBLE, WITHDRAWN · teams.source: DIRECT, DROP_SESSION, FEED, RESEARCH · teams.needed_axis: TECH_DATA, BUSINESS_MODEL, PEOPLE_EXPERIENCE, OPERATIONS_POLICY · team_members.role: LEADER, MEMBER · team_recruitments.needed_axis: TECH_DATA, BUSINESS_MODEL, PEOPLE_EXPERIENCE, OPERATIONS_POLICY · team_recruitments.status: OPEN, CLOSED · team_recruitments.closed_reason: CLOSED_BY_LEADER, SLOTS_FILLED, TEAM_FULL, TEAM_WITHDRAWN, REGISTRATION_CLOSED, APPLY_DEADLINE_PASSED · team_applications.status: PENDING, ACCEPTED, REJECTED, WITHDRAWN, CANCELLED
- research_projects.status: DRAFT, AWAITING_ADVISOR, AWAITING_UNIT, ACTIVE, AWAITING_ACCEPTANCE, CLOSED · research_members.status: PENDING, ACCEPTED, DECLINED, EXPIRED · research_decisions.stage: ADVISOR, UNIT · research_acceptances.outcome: PASS, FAIL · research_competition_links.direction: TO_COMPETITION, TO_RESEARCH · research_topics.status: OPEN, CLOSED · research_topic_applications.status: PENDING, ACCEPTED, DECLINED, WITHDRAWN
- submissions.status: DRAFT, SUBMITTED, LINK_FIX_REQUIRED, UNDER_REVIEW · submissions.review_verdict: OK, NEEDS_ATTENTION · submissions.first_review_snapshot_status: PENDING, SNAPSHOTTED, LEGACY_UNKNOWN, UNOBSERVABLE · submissions.first_review_verdict: OK, NEEDS_ATTENTION · submission_versions.source: AUTOSAVE, MANUAL, LOCAL_RECOVERY, OFFICIAL, LINK_FIX, DROP_TAKEAWAY · submission_links.check_status: PENDING, PUBLIC_OK, PRIVATE, BLOCKED_DOMAIN, UNREACHABLE · submission_files.scan_status: PENDING, CLEAN, INFECTED
- judge_assignments.status: ASSIGNED, IN_PROGRESS, LOCKED, REPLACED · judge_conflicts.kind: SAME_FACULTY, SUPERVISOR, OTHER · judge_faculty_reviews.status: CONFLICT, CLEARED · scores.status: DRAFT, LOCKED, UNLOCKED
- competition_results.status: STAGED, PUBLISHED · competition_results.outcome: AWARDED, ADVANCED, ELIMINATED · competition_results.medal: GOLD, SILVER, BRONZE (NULL khi không xếp hạng) · competition_results.post_choice: NONE, POST_TO_FEED, ARCHIVE_PRIVATE
- mentor_bookings.status: BOOKED, CANCELLED, DONE
- drop_sessions.status: SCHEDULED, COLLECTING, MATCHING, DISCUSSING, CHOOSING, CLOSED, POSTPONED
- drop_registrations.kind: INDIVIDUAL, TEAM · drop_registrations.filter_status: PENDING, ACCEPTED, REJECTED · drop_registrations.primary_axis / drop_registrations.secondary_axis: TECH_DATA, BUSINESS_MODEL, PEOPLE_EXPERIENCE, OPERATIONS_POLICY
- drop_rooms.kind: ONE_ON_ONE, TEAM_CANDIDATE · drop_rooms.status: DISCUSSING, CHOOSING, ENDED_EARLY, CLOSED · drop_rooms.outcome: TEAM_FORMED, CANDIDATE_JOINED, CONNECTION_SAVED, ENDED
- drop_participants.side: SOLO, TEAM, CANDIDATE · drop_messages.kind: USER, SYSTEM_PROMPT, SYSTEM_NOTICE · drop_reveal_choices.choice: REVEAL, SAVE_CONNECTION, END (REVEAL = "Lộ diện và lập đội" ở phòng 1-1, "Mời vào đội"/"Vào đội" ở phòng Đội–ứng viên)
- saved_connections.status: OPEN, EXPIRED, CLOSED · pbl_projects.source: MANUAL, SUGGESTED
- feed_posts.source: DIRECT, ELIMINATED_TEAM · feed_posts.status: VISIBLE, AUTO_HIDDEN, REMOVED · feed_comments.direction_tag: TECH_CONTRIBUTION, BUSINESS_CRITIQUE, RISK, JOIN_TEAM · feed_comments.status: VISIBLE, AUTO_HIDDEN, REMOVED · feed_reactions.kind: CREATIVE, FEASIBLE, IMPACTFUL, NEEDS_WORK · feed_connections.status: REQUESTED, REQUEST_EXPIRED, OPEN, EXPIRED, CLOSED, REVEALED
- moderation_reports.target_type: FEED_POST, FEED_COMMENT, DROP_MESSAGE, SAVED_CONNECTION_MESSAGE, FEED_CONNECTION_MESSAGE · moderation_reports.reason_code: SPAM, HARASSMENT, PERSONAL_INFO, IDEA_THEFT, INAPPROPRIATE, OTHER · moderation_reports.status: OPEN, AUTO_HIDDEN, RESOLVED_VIOLATION, RESOLVED_DISMISSED · sanctions.level: WARNING, ANON_RESTRICT_7D, ACCOUNT_LOCK · appeals.status: PENDING, ACCEPTED, REJECTED · alias_blocks.context_type: FEED_POST, DROP_ROOM, FEED_CONNECTION, SAVED_CONNECTION
- data_requests.kind: EXPORT, DELETE · data_requests.status: PENDING, PROCESSING, DONE, REJECTED · staff_role_requests.status: PENDING, APPROVED, REJECTED
- outbox_events.status: PENDING, PROCESSING, DONE, FAILED · notifications.channel: IN_APP, EMAIL, WEB_PUSH, ZALO · notification_preferences.channel: IN_APP, EMAIL, WEB_PUSH, ZALO · notification_preferences.event_group: DROP_REMINDER, REVEAL_ACCEPTED, DEADLINE, RESULTS, ROLE_EVENTS

## Quy ước API
- Thành công: trả thẳng đối tượng; danh sách trả `{ data: [...], meta: { page, size, total, totalPages } }`.
- Lỗi: `{ statusCode, errorCode, message, hint, details?, timestamp, path, correlationId }` — `hint` là hướng dẫn khắc phục; `details` (tùy chọn) chứa dữ liệu có cấu trúc hỗ trợ xử lý phía client (ví dụ danh sách trường lỗi cho `VALIDATION_ERROR`, từng mục kiểm tra cho `PREFLIGHT_FAILED`, lý do lọc cho `STATEMENT_REJECTED`, `retryAfterSeconds` cho `RATE_LIMITED`, hoặc `publishAt` cho `RESULTS_NOT_PUBLISHED` khi đã hẹn giờ).
- Phân trang: `page` từ 1, `size` mặc định 20, tối đa 100. Sắp xếp `sort=<trường>,<asc|desc>`.
- Xác thực: cookie phiên HTTP-only (`ud_session`) + header `X-CSRF-Token` cho request thay đổi dữ liệu. Socket.IO xác thực bằng cookie phiên khi bắt tay. Tài khoản `SUSPENDED` đăng nhập lại chỉ nhận phiên hạn chế `SUSPENDED_APPEAL_ONLY` (chỉ mở `API-04`, `API-05`, `API-71`, `API-72` để khiếu nại theo `QT11`; mọi route khác trả `403 ACCOUNT_SUSPENDED` và chặn Socket.IO).
- Nhóm đường dẫn: `/rounds`, `/auth`, `/me`, `/universities`, `/competitions` (công khai), `/public` (số liệu và kết quả cho trang chủ khách), `/teams`, `/team-recruitments` (tin tuyển thành viên), `/team-applications` (đơn vào đội), `/research-projects`, `/research-topics` (đề tài gợi ý của giảng viên), `/submissions`, `/drop-sessions`, `/drop-rooms`, `/saved-connections`, `/feed`, `/connections`, `/reports`, `/stats` (thống kê cho Quản trị viên và BTC), `/alias-blocks`, `/sanctions`, `/invitations`, `/notifications`, `/organizer/...` (BTC), `/judge/...`, `/mentor/...`, `/admin/...`, `/moderation/...`, `/health/live`, `/health/ready`.
- Quy ước tham số đường dẫn: tài nguyên công khai dùng `slug` (`/competitions/[slug]`); tài nguyên định danh theo ID dùng **UUIDv7** (validate bằng Zod `uuid()`, kết hợp phân quyền 2 lớp trả `404 NOT_FOUND` chống IDOR); đường dẫn mời bí mật dùng token ngẫu nhiên ≥ 128-bit lưu SHA-256 (`token_hash`); tham số `returnTo` chỉ nhận đường dẫn tương đối nội bộ (chống Open Redirect).
- Lỗi chung: 400 VALIDATION_ERROR, 401 UNAUTHENTICATED, 403 FORBIDDEN, 404 NOT_FOUND (cả khi truy cập tài nguyên của đội khác), 409 CONFLICT/các mã nghiệp vụ, 429 RATE_LIMITED.

## Màn hình (route Next.js App Router)
- Công khai: `/`, `/competitions`, `/competitions/[slug]`, `/competitions/[slug]/results`, `/feed`, `/login`.
- Sinh viên (mobile-first): `/me`, `/teams/recruiting`, `/teams/[teamId]`, `/teams/[teamId]/submissions/[roundId]`, `/research`, `/research/new`, `/research/[id]`, `/research/[id]/report`, `/drop`, `/drop/rooms/[roomId]`, `/saved-connections/[id]`, `/feed/[postId]`, `/connections/[id]`, `/notifications`.
- BTC/Giám khảo/Cố vấn/GVHD/Đơn vị NCKH/Admin (desktop-first): `/organizer/...`, `/judge/...`, `/mentor/...`, `/research/advisor`, `/research/unit`, `/admin/...`.

## Đề tài NCKH và chuyển tiếp Lab-to-Market

- Chủ nhiệm thuộc `research_projects.lead_id` và phải là tài khoản sinh viên. GVHD và đơn vị chủ trì có thể để trống khi tạo bản nháp. Kiểm tra đầy đủ thuyết minh, GVHD và đơn vị ở bước gửi. Chủ nhiệm tra cứu ứng viên qua API-148. Sinh viên xem lời mời PENDING của chính mình qua API-149 tại SC-42 và trả lời qua API-138. Người nhận lời mời chỉ trở thành cộng sự khi `research_members.status = ACCEPTED`. Khi gửi thuyết minh, lời mời còn PENDING chuyển EXPIRED trong cùng giao dịch. Người đã từ chối hoặc có lời mời hết hạn được mời lại sau thời gian chờ (mặc định 24 giờ) bằng cách cập nhật dòng cũ. GVHD chỉ thấy đề tài đã từng gửi; cán bộ đơn vị chỉ thấy đề tài GVHD đã từng đồng ý. Chi tiết theo từng endpoint ở [07 · Hợp đồng phân quyền NCKH](../07-hop-dong-phan-quyen-nckh.md).
- Khi GVHD hoặc cán bộ xử lý, kiểm tra người thực hiện và trạng thái hiện tại trong cùng giao dịch với việc ghi quyết định và cập nhật đề tài. Kiểm tra theo đơn vị của hồ sơ, chỉ tính thành viên đơn vị còn hiệu lực (`organizer_members.revoked_at IS NULL`). Hai yêu cầu xử lý cùng trạng thái chỉ được hoàn tất một lần. Báo cáo và kết luận được liên kết bằng khóa duy nhất.
- `TO_COMPETITION` dùng khóa duy nhất có điều kiện trên (project_id, competition_id). `TO_RESEARCH` dùng khóa duy nhất có điều kiện trên team_id. Khóa ngoại ghép buộc team_id và competition_id khớp nhau. Tạo hồ sơ đích, tư cách trưởng nhóm và liên kết trong một giao dịch. Khi tranh chấp khóa, hoàn tác toàn bộ lần tạo thua rồi đọc hồ sơ thắng theo quyền người gọi.
- Tên và tóm tắt được sao chép tại thời điểm tạo. Kiểm quyền trên từng hồ sơ khi trả liên kết, tệp, điểm hoặc nhận xét. Thành viên được mời lại trong phạm vi hồ sơ đích.
- Khi triển khai migration, thêm sáu bảng và cột `teams.project_summary` cho phép NULL. Đội thi đang hoạt động tiếp tục dùng được với giá trị NULL. API-147 nhận projectSummary nếu đội cũ chưa có tóm tắt; ghi phần bổ sung và tạo hồ sơ đích trong cùng giao dịch. Khi đã có liên kết, kiểm quyền và trả đích cũ trước khi kiểm đầu vào tạo mới. Kiểm tra trên staging với đội cũ trước khi mở hai thao tác chuyển tiếp.

Các trường, kiểu, ràng buộc, khóa và hành vi xóa nằm trong [thiết kế CSDL](../03-thiet-ke-csdl.md). Màn hình NCKH và Lab-to-Market (`SC-42–SC-47`, `UF-12–UF-13`) nằm trong [thiết kế UI](../05-thiet-ke-ui.md).


## Đồng bộ thiết kế CSDL theo PR #170 (T-004)

- `API-159`: chuyển đội sang `WITHDRAWN` trước lần nộp chính thức và đặt `team_members.left_at = now()` cho toàn bộ thành viên đang hoạt động, giữ lịch sử, vô hiệu hóa lời mời trong cùng transaction khóa đội.
- `submission_versions.content` giữ manifest bất biến `linksSnapshot[]`, `filesSnapshot[{fileId, objectKey, sha256, originalName}]` khi tạo `OFFICIAL`/`LINK_FIX`; `objectKey` ánh xạ `submission_files.storage_key`. `API-38 DELETE` với tệp thuộc bất kỳ manifest này chỉ ghi `submission_files.removed_at`: tệp rời hồ sơ và các lần nộp sau, bản ghi cùng object được giữ. Người chấm/Worker dùng snapshot của phiên bản chính thức; tạo snapshot và xóa tệp cùng khóa bài nộp.
- Kiểm tra lại và API-36 dùng `submitted_version_no`. Một lần sửa hợp lệ thêm đúng một phiên bản `LINK_FIX` và cập nhật con trỏ chính thức, giữ nội dung khác, tệp, phiên bản cũ và con trỏ bản nháp. `submissions.official_link_check` gắn kết quả với số phiên bản chính thức. API-28 trả tùy chọn `linkFixLinks` cho các URL chính thức còn được sửa trong hạn. Xem [hợp đồng tích hợp T-088](../09-submission-link-recheck.md).
- Giữ `ux_feed_conn_pair_active` cho `REQUESTED/OPEN/REVEALED`; khi mở kênh khóa bài đăng và kiểm giới hạn 5 kênh `OPEN/REVEALED` có `expires_at > now()` trong cùng transaction.
- `mentor_bookings.slot_id` unique khi `BOOKED/DONE`; chỉ `CANCELLED` giải phóng slot. `mentor_slots.round_id = NULL` là lịch chung cuộc thi, booking ghi vòng đang `OPEN` tại thời điểm đặt.
- Giữ D15: dọn ba bảng tin nhắn theo `purge_after`, loại trừ báo cáo `OPEN/AUTO_HIDDEN`, giữ metadata phòng. Dọn/ẩn danh hóa `evidence_snapshot` chậm nhất 180 ngày sau `resolved_at` của `RESOLVED_VIOLATION/RESOLVED_DISMISSED`. Audit payload chỉ giữ ID/trạng thái cần thiết, loại token/OTP và PII dư thừa trước khi ghi.
- `vku.udn.vn`, `ued.udn.vn` giữ `account_type = STUDENT`; cấp `STAFF` qua xác minh Admin A01/A02 hoặc lời mời định danh đã xác minh, không qua mailbox đơn thuần, không thêm `MIXED`.
- `push_subscriptions` lưu Web Push của `API-76`: `endpoint`, `keys.p256dh → p256dh`, `keys.auth → auth_secret`, gắn `user_id` (FK `users.id ON DELETE CASCADE`). `alias_blocks.id` là UUIDv7 trả dưới tên `blockId` tại `API-150` và dùng tại `API-70 DELETE`; cặp người chặn/bị chặn vẫn UNIQUE, không lộ `blocked_user_id`.
- `rounds.mentoring_enabled`, `rounds.results_publish_at`, `rounds.results_published_at` thay vị trí cũ trên `competitions`, phục vụ `API-94/API-104`; không lưu trùng. `pbl_projects.semester/summary`, `competitions.eligibility_summary/prize_structure`, `organizer_units.contact_name/contact_email`, `research_reports.note` bổ sung cho các API/màn hình đã có.
- `drop_registrations.reject_reason` là `TEXT[] NULL`, nguồn của `filterReasons[]` tại `API-46/API-47/API-49` và `WS-02 room_state`; phần tử chỉ gồm `TOO_SHORT`, `DUPLICATE`, `COPIED_PROMPT`, `INAPPROPRIATE`, `PERSONAL_INFO`, không chứa NULL. `WS-02` giữ nguyên các trường cũ và thêm `filterReasons[]` ở cấp payload. Trường này chỉ phản ánh bản đăng ký của chính người nhận (`drop_participants.registration_id`), không nằm trong `participants[]`, không kèm `user_id`, `registration_id`, danh tính hay nội dung nhận định; trả `[]` khi không có bản đăng ký hoặc `reject_reason` NULL. Quyền vào phòng vẫn kiểm ở `WS-01`. Cách gửi riêng theo người nhận và quy ước `[]` là đề xuất bảo vệ ẩn danh trong PR #170, chờ Tech Lead xác nhận.
- `API-14` giữ nguyên: tệp export lưu tối đa 7 ngày; URL tải tối đa 24 giờ và không vượt `export_expires_at`. URL do Web ký và trả tệp qua Web, không phải presigned URL của S3, vì kho tệp chỉ mở trong mạng nội bộ (T-045). Tiếp tục dùng Redis `msg_idem`; không thêm `client_msg_id` vào bảng tin nhắn.

## Quyết định triển khai API-98/99/100 (T-062)

- API-98 chỉ nhận vòng `CLOSED` hoặc `JUDGING`, trước `judging_deadline` nếu có; bài phải thuộc vòng và ở trạng thái `SUBMITTED`, `LINK_FIX_REQUIRED` hoặc `UNDER_REVIEW` (không làm thay đổi trạng thái bài, `link_fix_deadline`, lịch sử phiên bản hoặc manifest). Tất cả thao tác khóa cuộc thi trước khi kiểm thành viên BTC, lời mời, COI, rà soát khoa và lịch sử mentor.
- API-98 AUTO nhận danh sách bài trong `assignments`; từng `judgeIds` phải là `[]`. Mỗi bài được bổ sung đến đúng 2 Giám khảo hợp lệ còn thiếu, ưu tiên số phân công `ASSIGNED/IN_PROGRESS/LOCKED` thấp nhất, hòa thì theo `judgeId` tăng dần. AUTO bỏ qua ứng viên COI, PENDING_REVIEW hoặc không đủ điều kiện; thiếu 2 người sau xử lý thì rollback toàn batch với `MIN_JUDGES_REQUIRED`.
- API-98 MANUAL nhận judgeIds cần thêm, giữ các assignment hiện hữu và không thay thế; retry cùng submission/judge là idempotent. COI trả `COI_CONFLICT`; PENDING_REVIEW trả `CONFLICT` với `details.reason=FACULTY_REVIEW_PENDING`; invitation không ACCEPTED trả `CONFLICT`. Sau khi thêm, mỗi bài phải có ít nhất 2 assignment hợp lệ. Batch nguyên tử.
- API-99 chỉ thay `ASSIGNED` hoặc `IN_PROGRESS` khi `dueAt` khác NULL và `dueAt < server now`. `LOCKED`, `REPLACED`, cùng Giám khảo hoặc Giám khảo đã có assignment active đều bị từ chối. Assignment cũ được giữ lịch sử/điểm, đổi `REPLACED` và liên kết `replacedById`; thay thế không được làm bài còn dưới 2 Giám khảo hợp lệ.
- API-100 chỉ mở khóa khi score và assignment đều `LOCKED`; `rounds.results_published_at` tại đúng vòng khác NULL thì trả `RESULTS_ALREADY_PUBLISHED`. Kết quả `STAGED` chưa công bố không chặn. Chuyển score `UNLOCKED`, assignment `IN_PROGRESS`, lưu actor/lý do, giữ nguyên giá trị/nhận xét/score_items và audit + outbox thông báo Giám khảo trong transaction. Dedupe theo lần khóa (`locked_at`) để retry không phát đôi.

## T-060 organizer competition policies

- API-84: only DRAFT is editable. Absent fields are preserved. Present rounds/rubric collections replace the list; existing IDs retain identity and items without IDs are created. Rounds require at least one item and cannot remove a referenced round. Rubric requires 3-5 criteria; score_items prevent edits/removal. dropQuestions replaces, [] clears, and null is invalid. dropSchedule absent preserves; [] removes only official SCHEDULED sessions without registrations, rooms, or participants; failure rolls back the PATCH.
- API-85 publish requires an APPROVED unit, DRAFT competition, valid round/rubric/team configuration and at least one official batch-0 SCHEDULED session. No future-date requirement; publish does not open a round. Archive is RESULTS_PUBLISHED to ARCHIVED and conflicts while any drop session is active. Delete only accepts an unreferenced DRAFT and retains audit history.
- API-154 deletes only UPCOMING rounds without submissions, assignments, results, or mentoring configuration; references return RESOURCE_IN_USE regardless of round status. The competition lock, audit, deletion and resequencing of following rounds are transactional to preserve first-round and preceding-round eligibility. API-164 returns editable detail, including IDs, to active members of the owning unit in any competition status.
- API-86: multipart/form-data with exactly one `file`, PDF MIME/extension and `%PDF-` signature, maximum 20 MiB. Upload is allowed only to DRAFT by an active owning-unit member; recheck membership/status under the competition lock after storage write. Inspect the full PDF structure before any storage write (ADR-53). Encrypted or unreadable files, and files with JavaScript, launch/remote-file/form-submission actions, rich media, XFA or attachments, return INVALID_FILE_TYPE without writing S3 or changing the DB key. Store under an unguessable server key; update DB/audit atomically, delete the old object only after commit, and retry/log orphan cleanup. API-85 DRAFT deletion removes an attached rules object only after the DB transaction commits.
- API-87: round status advances one step at a time. OPEN requires a PUBLISHED competition and opensAt reached; rounds after the first also require the immediately preceding round DONE with published ADVANCED results. CLOSED is allowed only at or after submissionDeadline. The transition enqueues an idempotent official-link recheck for each current submitted version. JUDGING requires every official submission to have a current-version link check (PUBLIC_OK links, or an expired link-fix window recorded by the worker), all referenced files CLEAN, and at least two currently eligible judges per submission; it moves submissions to UNDER_REVIEW. When the final round enters JUDGING, the competition moves PUBLISHED to JUDGING after earlier rounds are DONE with published results. DONE requires non-empty results and every result PUBLISHED. API-167 allows draft creation and edits only when the immediate preceding round has a PUBLISHED ADVANCED result; STAGED outcomes are not disclosed.

## T-096 N11 statistics contract

- API-108 is all-time and competition scoped. API-129 accepts optional ISO-8601 timestamps with offsets; both `from` and `to` are inclusive, and `to >= from`. API-129 cohorts use `drop_rooms.closed_at` for ended DROP rooms, `submissions.first_review_at` for first-review snapshots, message `created_at` for report density, `teams.created_at` for the matrix and university rates, and `competitions.created_at` for setup duration.
- Drop-to-team rate is non-trial closed rooms with outcome `TEAM_FORMED` or `CANDIDATE_JOINED` divided by all non-trial closed rooms. University inter-school rate is active teams at a university with at least two distinct active-member universities divided by active teams containing that university. Deduplicate universities per team before creating unordered pairs; each team contributes once per pair. Exclude trial sessions/teams. Exclude `DROP_SESSION` teams without a traceable source room/session from team metrics and return their count in `dataQuality.dropTeamsExcludedMissingSource`.
- First-submit validity uses only a provable immutable snapshot: verdict recorded while the reviewed version has source `OFFICIAL` and no earlier `OFFICIAL` or `LINK_FIX` version exists for the submission, written once in the locked review transaction. Drafts and official versions share one version sequence, so the first official version is not necessarily version 1. Submitted rows existing before migration are `LEGACY_UNKNOWN`; a first review when only a later version remains is `UNOBSERVABLE`. Exclude both from the denominator and do not infer a first verdict from the mutable current verdict. The denominator contains reviewed, proven first submissions only. The `firstSubmitLegacyUnknown` data-quality count is cumulative across all history even when API-129 has a time range, because legacy rows have no trustworthy first-review timestamp; `firstSubmitUnobservable` uses its recorded first-review attempt time.
- `reportsPer1000Messages = reportCount / messageCount * 1000` and can exceed 1. The source is retained `DROP_MESSAGE` rows with kind `USER` plus retained `SAVED_CONNECTION_MESSAGE` rows; exclude system and trial messages. Filter the message cohort by `message.created_at`; count reports targeting messages in that retained cohort regardless of `moderation_reports.created_at`. API-108 includes only messages linked to that competition; API-129 includes the system.
- Setup duration is from `competitions.created_at` to the first `COMPETITION_PUBLISHED` audit. API-108 returns `MEASURED`, `NOT_PUBLISHED` for DRAFT without audit, or `AUDIT_MISSING` for a non-DRAFT competition without audit. API-129 returns the arithmetic mean for competitions created in the range, plus `sampleSize`, `draftCount`, and `publishedAuditMissingCount`; only competitions with publish audit contribute to the mean.
- Ratio fields are `{numerator,denominator,value}` with `value` in 0..1, or `null` when denominator is 0. Density is `{reportCount,messageCount,value}`, with null when there are no messages. API-108 returns `{competitionId,metrics:{dropToTeamRate,interSchoolRateByUniversity,firstSubmitValidRate,reportsPer1000Messages,setupDuration},dataQuality}`. API-129 returns `{period,universities:[{universityId,name}],pairs:[{universityIds:[id,id],teamCount}],metrics,dataQuality}`. Use the common error envelope: API-108 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`, 404 `NOT_FOUND`; API-129 400 `VALIDATION_ERROR`, 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`.

Example API-108:

```json
{
  "competitionId": "01940000-0000-7000-8000-000000000001",
  "metrics": {
    "dropToTeamRate": {"numerator": 12, "denominator": 20, "value": 0.6},
    "interSchoolRateByUniversity": [{"universityId": "01940000-0000-7000-8000-000000000002", "universityName": "University A", "numerator": 3, "denominator": 5, "value": 0.6}],
    "firstSubmitValidRate": {"numerator": 7, "denominator": 10, "value": 0.7},
    "reportsPer1000Messages": {"reportCount": 2, "messageCount": 500, "value": 4},
    "setupDuration": {"status": "MEASURED", "valueHours": 24.5}
  },
  "dataQuality": {"firstSubmitLegacyUnknown": 0, "firstSubmitUnobservable": 1, "dropTeamsExcludedMissingSource": 2}
}
```

Example API-129:

```json
{
  "period": {"from": "2026-01-01T00:00:00Z", "to": "2026-12-31T23:59:59Z"},
  "universities": [{"universityId": "01940000-0000-7000-8000-000000000002", "code": "UNA", "name": "University A"}],
  "pairs": [{"universityIds": ["01940000-0000-7000-8000-000000000002", "01940000-0000-7000-8000-000000000003"], "teamCount": 4}],
  "metrics": {
    "dropToTeamRate": {"numerator": 12, "denominator": 20, "value": 0.6},
    "interSchoolRateByUniversity": [{"universityId": "01940000-0000-7000-8000-000000000002", "universityName": "University A", "numerator": 3, "denominator": 5, "value": 0.6}],
    "firstSubmitValidRate": {"numerator": 7, "denominator": 10, "value": 0.7},
    "reportsPer1000Messages": {"reportCount": 2, "messageCount": 500, "value": 4},
    "setupDuration": {"meanHours": 24.5, "sampleSize": 8, "draftCount": 2, "publishedAuditMissingCount": 1}
  },
  "dataQuality": {"firstSubmitLegacyUnknown": 0, "firstSubmitUnobservable": 1, "dropTeamsExcludedMissingSource": 2}
}
```

- Pure calculations belong in `packages/core`; database reads/aggregation belong in `packages/db`; Web handles routes, authentication, and authorization. Queries are fixed-count aggregate queries, without N+1 access.

## T-063 API-110/111/112/113 scoring contract

- API-110 lists only the signed-in judge's current eligible assignments. Filters are competition, round and assignment status; GET does not modify assignment or score state.
- API-111 returns the OFFICIAL/LINK_FIX submitted version, current rubric and score. Reading is allowed during JUDGING with UNDER_REVIEW submissions, or after DONE only for an eligible judge whose assignment and score are both LOCKED. UPCOMING, OPEN and CLOSED rounds are not readable. GET is read-only.
- API-111 includes file metadata from the official manifest only. T-063 adds no file viewer, download endpoint, presigned URL, storage key or internal hash. Future retrieval via API-38 must check current access, COI and CLEAN malware-scan status.
- API-92 chỉ cho BTC đúng đơn vị đọc bản OFFICIAL hoặc LINK_FIX và metadata tệp CLEAN. API-93 dùng PUT /api/v1/organizer/submissions/{submissionId}/review với note, verdict và version để ngăn lưu nhận xét vào phiên bản đã thay đổi.
- SC-33 và API-112 nhận điểm từng tiêu chí từ 1 đến 10, bước 0,1. Giao diện chấp nhận 8,5 hoặc 8.5, API nhận số JSON và từ chối giá trị ngoài bước. QT9 so sánh tổng theo đơn vị một phần mười trước khi làm tròn điểm trung bình đến hai chữ số thập phân.
- API-112 replaces all score items. Omitted rubric criteria remain unscored; an empty array clears all items. overallComment is required and may be string or null. Writes require JUDGING, UNDER_REVIEW, unpublished results, an eligible assignment and current COI clearance. The first save advances ASSIGNED to IN_PROGRESS. A LOCKED score returns SCORE_LOCKED.
- After API-100 unlock, edits retain UNLOCKED until API-113 relocks; changed content clears average and locked_at, while an identical PUT preserves them. due_at is not a hard write cutoff.
- SC-33 gửi X-Score-Revision từ API-112 khi gọi API-113. So sánh điểm, nhận xét từng tiêu chí và nhận xét chung dưới khóa trong giao dịch. Lệch phiên bản trả 409 CONFLICT, không khóa điểm. Giữ tương thích với client cũ chưa gửi header.
- API-113 requires exactly one score from 1 to 10 for each of the current three to five rubric criteria. It computes an unweighted arithmetic mean and stores NUMERIC(4,2) using PostgreSQL rounding. Score and assignment become LOCKED atomically.
- All score writes validate authorization, eligibility, COI, round/submission state and result publication in one transaction with lock order competition -> assignment -> score. Admin has no score write API.

## Xếp hạng và kết quả dự thảo (T-064, QT9, QT10)

- API-101/102 xét các đội chưa rút có bài `SUBMITTED` hoặc `UNDER_REVIEW` thuộc đúng vòng và cuộc thi. Mỗi bài cần ít nhất hai bảng điểm đủ tiêu chí với cả assignment và score `LOCKED` của giám khảo còn hợp lệ theo QT9. Nếu thiếu, trả `409 SCORING_INCOMPLETE`.
- Tính điểm tổng hợp từ trung bình cộng điểm gốc của các bảng điểm đủ điều kiện. Khi bằng nhau, so điểm trung bình cộng của từng tiêu chí qua các giám khảo đó, theo `tie_break_priority` tăng dần (`1` ưu tiên cao nhất), điểm cao hơn đứng trước. So sánh các phân số theo giá trị chính xác, chỉ làm tròn đến hai chữ số khi trả hoặc lưu điểm. Không dùng `scores.average` đã làm tròn để so hạng.
- Nếu mọi tiêu chí vẫn bằng nhau, API-101 trả cùng hạng tạm, `tieNeedsDecision: true` và `tieGroups` cho BTC. QT9 không đặt thêm tiêu chí phá hòa tự động. API-102 yêu cầu một quyết định có lý do và thứ tự đầy đủ cho mỗi nhóm vẫn hòa, chỉ áp dụng trong nhóm đó.
- API-103 trả thêm stale, publishAt và publishedAt. Hai mốc thời gian ISO 8601 lấy theo vòng, trả null nếu chưa hẹn hoặc chưa công bố. Khi có dự thảo, stale=true nếu thiếu dấu phiên bản, thiếu điểm hợp lệ hoặc rubric, đội, giám khảo đủ điều kiện, điểm hoặc thời điểm khóa thay đổi. Hai lớp vẫn là bản đã lưu để BTC đối chiếu. Khi stale=true cần rà soát và lưu lại trước khi công bố. API-104 và Worker của T-065 cần kiểm tra lại dữ liệu trong giao dịch công bố, cả khi hẹn giờ. Đã chốt ở #304 (TV1, 19/12): chưa chốt điểm thì không công bố. API-104 trả `409 SCORES_NOT_FINALIZED` khi còn bảng điểm mở khóa chưa khóa lại hoặc dự thảo stale; Worker đến giờ thì hủy lịch, giữ STAGED, ghi audit `RESULTS_SCORES_NOT_FINALIZED` và báo BTC. Cả hai dùng `scoresFinalized` của `@ud-nexus/results-publisher`.
- API-102 từ chối ký tự U+0000 trong `awardTitle`, `publicSummary`, `councilComment` và lý do phá hòa với `400 VALIDATION_ERROR`. API lưu trọn bộ kết quả `STAGED` theo vòng. Tính lại xếp hạng dưới khóa cuộc thi của T-063, khóa vòng để kiểm tra công bố và trạng thái: vòng phải `JUDGING`; vòng cuối yêu cầu cuộc thi `JUDGING` hoặc `RESULTS_STAGED`, vòng giữa yêu cầu `PUBLISHED` hoặc `JUDGING`. Trạng thái không hợp lệ trả `409 CONFLICT`; ghi điểm/hạng/lý do và audit quyết định trong cùng giao dịch. API-104 và Worker cần dùng cùng thứ tự khóa cuộc thi → vòng khi tích hợp, đồng thời xử lý việc điểm có thể được mở khóa sau lần lưu gần nhất.
- API-103 cho BTC đúng đơn vị xem `publicLayer` gồm các đội `AWARDED`/`ADVANCED` với tên giải và tóm tắt, `privateLayer` chứa kết quả và nhận xét Hội đồng của từng đội. Hai lớp không chứa thứ hạng nội bộ, lý do phá hòa hoặc bảng điểm. Hồ sơ sinh viên và quyền nộp vòng sau chỉ đọc kết quả `PUBLISHED`.

## Xét duyệt Hội đồng theo vòng (B08, B09, J06)

- Cuộc thi tạo qua API sử dụng `council_required`. Cuộc thi cũ giữ quy trình cũ. Điểm và thứ hạng được giữ nguyên. Vòng trung gian chọn ít nhất một đội ADVANCED, các đội còn lại ELIMINATED. Vòng cuối chỉ AWARDED có tên giải hoặc ELIMINATED.
- API-101 trả quyết định phá hòa cho BTC khi nhóm đã lưu còn khớp. API-102 kiểm tra councilVersion và yêu cầu councilReason nếu chọn đội đứng sau thay đội đứng trước. Một lý do áp dụng cho toàn bộ đội bị ảnh hưởng. API-103 trả trạng thái duyệt riêng ngoài hai lớp. Không gửi lý do nội bộ tới sinh viên.
- GET API-171 và POST API-172 dùng `/api/v1/rounds/{roundId}/council`. BTC chỉ định Trưởng BGK đủ điều kiện với mọi đội, khác người lập. BTC trình DRAFT → PENDING_APPROVAL hoặc thu hồi về DRAFT. Trưởng BGK chỉ xem khi được trình, xác nhận APPROVED hoặc trả RETURNED kèm lý do. BTC lưu lại trước khi trình lại. Mỗi thay đổi tăng version dưới khóa cuộc thi rồi vòng. Phiên bản cũ trả 409.
- API-104 và Worker đối chiếu nội dung đã duyệt, tư cách Trưởng BGK và phiên bản điểm. Khi xác nhận mất hiệu lực, Worker hủy lịch, giữ STAGED, ghi RESULTS_APPROVAL_INVALID và thông báo BTC. Nếu điểm thay đổi thì xử lý SCORES_NOT_FINALIZED như trước. Hủy lịch trước khi đổi dự thảo hoặc thay Trưởng BGK.
