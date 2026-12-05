# Quy ước chung cho bộ thiết kế (dùng chung cho Tab 2 API, Tab 3 CSDL, Tab 5 UI)

Nguồn yêu cầu: `UD_NEXUS_Dac-ta-de-tai.xlsx` (v1.1). Mã chức năng (G01…N16) và mã quy tắc (QT1–QT12) lấy nguyên từ đặc tả, không đặt lại.
Hệ thống KHÔNG dùng AI/LLM. Phiên ghép đội chỉ có phòng 1-1 và Đội–ứng viên. Bảng tin: chủ bài hoặc người bình luận gửi yêu cầu Kết nối, bên kia chấp nhận thì mở kênh 72 giờ, mỗi bên chọn Xem danh tính bất kỳ lúc nào (hạn chót 24 giờ sau khi kênh hết hạn).

## Quy ước đặt tên
- CSDL PostgreSQL: bảng và cột `snake_case`, số nhiều cho tên bảng, khóa chính `id UUID` sinh theo chuẩn **UUIDv7** (riêng bảng nối dùng khóa ghép `UUID`, bảng nội bộ `audit_logs` giữ `id BIGSERIAL` cho chuỗi băm), thời gian `TIMESTAMPTZ` lưu UTC, trạng thái dùng `VARCHAR(n)` + `CHECK (... IN (...))` với giá trị VIẾT_HOA.
- API JSON: `camelCase`. Tiền tố `/api/v1`. Sự kiện Socket.IO: `snake_case`.
- Mã endpoint: `API-01`, `API-02`… Mã sự kiện realtime: `WS-01`… Mã màn hình: `SC-01`…

## Danh sách bảng (tên cố định — API và UI phải dùng đúng tên này)
universities, email_domains, users, auth_sessions, consent_records, data_requests,
organizer_units, organizer_members, invitations,
competitions, rounds, rubric_criteria,
teams, team_members,
submissions, submission_versions, submission_links, submission_files,
judge_assignments, judge_conflicts, scores, score_items, competition_results,
mentor_slots, mentor_bookings, mentor_feedbacks,
drop_sessions, drop_registrations, drop_rooms, drop_participants, drop_messages, drop_reveal_choices,
saved_connections, saved_connection_messages, takeaway_cards, pbl_projects,
feed_posts, feed_aliases, feed_comments, feed_reactions, feed_connections, feed_connection_messages,
moderation_reports, sanctions, appeals, alias_blocks,
audit_logs, notifications, notification_preferences, outbox_events

Khóa chỉnh sửa theo trường (QT7), mã OTP 6 số xác minh email trường (khóa `verify_email:{userId}`, lưu hash với TTL 10 phút, tối đa 5 lần sai — ADR-15) và khóa chống gửi trùng HTTP (`Idempotency-Key`, khóa `idem:{userId}:{method}:{path}:{key}`, TTL 24 giờ) lưu trong Redis, KHÔNG tạo bảng riêng trong PostgreSQL. Phiên đăng nhập lưu ở bảng `auth_sessions`.

## Giá trị trạng thái (enum) cố định
- users.account_status: ACTIVE, ANON_RESTRICTED, SUSPENDED · users.verification_status: DOMAIN_VERIFIED, UNVERIFIED, MANUALLY_VERIFIED · users.system_role: STUDENT, STAFF, ADMIN (vai trò BTC/Giám khảo/Cố vấn theo phạm vi nằm ở organizer_members, judge_assignments/invitations, mentor_slots)
- email_domains.account_type: STUDENT, STAFF · email_domains.provider: GOOGLE, MICROSOFT
- organizer_units.status: PENDING, NEEDS_INFO, APPROVED, REJECTED · organizer_members.role: LEAD, COLLABORATOR
- invitations.kind: JUDGE, MENTOR, ORGANIZER_MEMBER · invitations.status: PENDING, ACCEPTED, EXPIRED, REVOKED
- competitions.template: HACKATHON_48H, STARTUP_3_ROUNDS, DIGITAL_TRANSFORMATION · competitions.status: DRAFT, PUBLISHED, JUDGING, RESULTS_STAGED, RESULTS_PUBLISHED, ARCHIVED
- rounds.status: UPCOMING, OPEN, CLOSED, JUDGING, DONE
- teams.status: RECRUITING, ELIGIBLE, WITHDRAWN · teams.source: DIRECT, DROP_SESSION, FEED · team_members.role: LEADER, MEMBER
- submissions.status: DRAFT, SUBMITTED, LINK_FIX_REQUIRED, UNDER_REVIEW · submission_links.check_status: PENDING, PUBLIC_OK, PRIVATE, BLOCKED_DOMAIN, UNREACHABLE
- judge_assignments.status: ASSIGNED, IN_PROGRESS, LOCKED, REPLACED · scores.status: DRAFT, LOCKED, UNLOCKED
- competition_results.status: STAGED, PUBLISHED · competition_results.outcome: AWARDED, ADVANCED, ELIMINATED · competition_results.post_choice: NONE, POST_TO_FEED, ARCHIVE_PRIVATE
- mentor_bookings.status: BOOKED, CANCELLED, DONE
- drop_sessions.status: SCHEDULED, COLLECTING, MATCHING, DISCUSSING, CHOOSING, CLOSED, POSTPONED
- drop_registrations.kind: INDIVIDUAL, TEAM · drop_registrations.filter_status: PENDING, ACCEPTED, REJECTED · strength/needed axis: TECH_DATA, BUSINESS_MODEL, PEOPLE_EXPERIENCE, OPERATIONS_POLICY
- drop_rooms.kind: ONE_ON_ONE, TEAM_CANDIDATE · drop_rooms.status: DISCUSSING, CHOOSING, ENDED_EARLY, CLOSED · drop_rooms.outcome: TEAM_FORMED, CANDIDATE_JOINED, CONNECTION_SAVED, ENDED
- drop_reveal_choices.choice: REVEAL, SAVE_CONNECTION, END (REVEAL = "Lộ diện và lập đội" ở phòng 1-1, "Mời vào đội"/"Vào đội" ở phòng Đội–ứng viên)
- saved_connections.status: OPEN, EXPIRED, CLOSED
- feed_connections.status: REQUESTED, REQUEST_EXPIRED, OPEN, EXPIRED, CLOSED, REVEALED
- moderation_reports.status: OPEN, AUTO_HIDDEN, RESOLVED_VIOLATION, RESOLVED_DISMISSED · sanctions.level: WARNING, ANON_RESTRICT_7D, ACCOUNT_LOCK · appeals.status: PENDING, ACCEPTED, REJECTED
- data_requests.kind: EXPORT, DELETE · data_requests.status: PENDING, PROCESSING, DONE, REJECTED
- outbox_events.status: PENDING, PROCESSING, DONE, FAILED · notifications.channel: IN_APP, EMAIL, WEB_PUSH, ZALO

## Quy ước API
- Thành công: trả thẳng đối tượng; danh sách trả `{ data: [...], meta: { page, size, total, totalPages } }`.
- Lỗi: `{ statusCode, errorCode, message, hint, timestamp, path, correlationId }` — `hint` là hướng dẫn khắc phục.
- Phân trang: `page` từ 1, `size` mặc định 20, tối đa 100. Sắp xếp `sort=<trường>,<asc|desc>`.
- Xác thực: cookie phiên HTTP-only (`ud_session`) + header `X-CSRF-Token` cho request thay đổi dữ liệu. Socket.IO xác thực bằng cookie phiên khi bắt tay.
- Nhóm đường dẫn: `/auth`, `/me`, `/universities`, `/competitions` (công khai), `/teams`, `/submissions`, `/drop-sessions`, `/drop-rooms`, `/feed`, `/connections`, `/notifications`, `/organizer/...` (BTC), `/judge/...`, `/mentor/...`, `/admin/...`, `/moderation/...`, `/health/live`, `/health/ready`.
- Quy ước tham số đường dẫn: tài nguyên công khai dùng `slug` (`/competitions/[slug]`); tài nguyên định danh theo ID dùng **UUIDv7** (validate bằng Zod `uuid()`, kết hợp phân quyền 2 lớp trả `404 NOT_FOUND` chống IDOR); đường dẫn mời bí mật dùng token ngẫu nhiên ≥ 128-bit lưu SHA-256 (`token_hash`); tham số `returnTo` chỉ nhận đường dẫn tương đối nội bộ (chống Open Redirect).
- Lỗi chung: 400 VALIDATION_ERROR, 401 UNAUTHENTICATED, 403 FORBIDDEN, 404 NOT_FOUND (cả khi truy cập tài nguyên của đội khác), 409 CONFLICT/các mã nghiệp vụ, 429 RATE_LIMITED.

## Màn hình (route Next.js App Router)
- Công khai: `/`, `/competitions`, `/competitions/[slug]`, `/competitions/[slug]/results`, `/feed`, `/login`.
- Sinh viên (mobile-first): `/me`, `/teams/[teamId]`, `/teams/[teamId]/submissions/[roundId]`, `/drop`, `/drop/rooms/[roomId]`, `/feed/[postId]`, `/connections/[id]`, `/notifications`.
- BTC/Giám khảo/Cố vấn/Admin (desktop-first): `/organizer/...`, `/judge/...`, `/mentor/...`, `/admin/...`.
