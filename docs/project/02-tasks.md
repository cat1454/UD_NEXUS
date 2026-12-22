<!-- TỰ SINH từ docs/project/plan.json bằng `node scripts/project/plan.mjs render`. Đừng sửa tay: sửa plan.json rồi chạy lại lệnh. -->

# 02 · Danh sách task

Tổng: **194 task**, **641 giờ**. Mỗi task ≤ 4 giờ. Demo: **2027-01-09**.

## Lịch tuần

| Tuần | Tên | Từ | Đến | Sức chứa cả nhóm (TB/người) |
|---|---|---|---|---:|
| W0 | Tuần 0 · Thiết kế | 2026-12-03 | 2026-12-07 | 60 giờ (12 giờ) |
| W1 | Tuần 1 · Nền tảng | 2026-12-08 | 2026-12-14 | 150 giờ (30 giờ) |
| W2 | Tuần 2 · Luồng cuộc thi lõi | 2026-12-15 | 2026-12-21 | 150 giờ (30 giờ) |
| W3 | Tuần 3 · Realtime & mở rộng | 2026-12-22 | 2026-12-28 | 150 giờ (30 giờ) |
| W4 | Tuần 4 · Hoàn thiện (nghỉ 1/1) | 2026-12-29 | 2027-01-04 | 125 giờ (25 giờ) |
| W5 | Tuần 5 · Ổn định & Demo | 2027-01-05 | 2027-01-09 | 100 giờ (20 giờ) |

## Tải công việc theo người và tuần (giờ)

| Thành viên | Mục tiêu | W0 | W1 | W2 | W3 | W4 | W5 | Tổng (tỷ lệ) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| TV1 · **Huỳnh Phước Phú** (`@cat1454`) — Tech Lead – Nền tảng · Realtime & DevOps | 40% | 10 / 24 | 59,5 / 60 | 60 / 60 | 60 / 60 | 50 / 50 | 38 / 40 | 277,5 (43,3%) |
| TV2 · **Nguyễn Thị Cẩm Tuyền** (`@lacachua`) — Core Dev – Đội thi · Bài nộp & Tệp (BE+FE) | 20% | 3 / 12 | 20 / 30 | 30 / 30 | 30 / 30 | 24 / 25 | 7 / 20 | 114 (17,8%) |
| TV3 · **Huỳnh Mỹ Ngọc** (`@hmngoc476`) — Core Dev – BTC · Chấm điểm & Kiểm duyệt (BE+FE) | 20% | 3 / 12 | 21 / 30 | 28,5 / 30 | 29 / 30 | 24 / 25 | 17 / 20 | 122,5 (19,1%) |
| TV4 · **Nguyễn Thị Thư** (`@ntthuw`) — Full-stack – Cổng cuộc thi · Hồ sơ & Cố vấn SV | 10% | 3 / 6 | 15 / 15 | 9 / 15 | 15 / 15 | 12,5 / 12,5 | 4,5 / 10 | 59 (9,2%) |
| TV5 · **Trần Hữu Đạt** (`@tranhuudat1809-tech`) — Full-stack & QA – Xác minh · Cố vấn BTC & Nghiệm thu | 10% | 2 / 6 | 13,5 / 15 | 15 / 15 | 15 / 15 | 12,5 / 12,5 | 10 / 10 | 68 (10,6%) |

## Milestone 1 · Thiết kế

**Tuần:** W0 · **Hạn:** 2026-12-07 · **Tổng:** 8 task, 21 giờ

**Mục tiêu:** Hoàn thiện và rà soát sheet thiết kế (phân tích yêu cầu, API, CSDL, task, UI), wireframe, design system; tạo board và issue.

**Điều kiện hoàn thành milestone:**

- Sheet thiết kế đủ 6 tab, đã được cả nhóm rà soát và chốt phạm vi
- Toàn bộ issue đã có trên GitHub Project ở cột Backlog

| Mã | Công việc | Label | Chức năng | Ưu tiên | Phụ trách | Tuần | Giờ | Phụ thuộc |
|---|---|---|---|---|---|---|---:|---|
| [T-001](https://github.com/cat1454/UD_NEXUS/issues/1) | Rà soát Tab 1 – Phân tích yêu cầu | docs | — | Cao | TV1 | W0 | 2 | — |
| [T-002](https://github.com/cat1454/UD_NEXUS/issues/2) | Tạo board GitHub Project 5 cột, đồng bộ issue từ plan.json, bật branch protection | docs | — | Cao | TV1 | W0 | 2 | T-001 |
| [T-003](https://github.com/cat1454/UD_NEXUS/issues/3) | Rà soát Tab 2 Tài liệu API: phủ đủ chức năng, mã lỗi, quy ước | docs | — | Cao | TV2 | W0 | 3 | — |
| [T-004](https://github.com/cat1454/UD_NEXUS/issues/4) | Rà soát Tab 3 Thiết kế CSDL: khóa, ràng buộc, chỉ mục, hành vi khi xóa | docs | — | Cao | TV3 | W0 | 3 | — |
| [T-005](https://github.com/cat1454/UD_NEXUS/issues/5) | Xác nhận danh sách tên miền email chính thức của các trường thành viên ĐHĐN | docs | — | Trung bình | TV5 | W0 | 2 | — |
| [T-006](https://github.com/cat1454/UD_NEXUS/issues/6) | Rà soát thuật toán ghép phòng và sự kiện Socket.IO; viết bảng ca kiểm thử | docs | — | Cao | TV1 | W0 | 3 | — |
| [T-007](https://github.com/cat1454/UD_NEXUS/issues/7) | Rà soát Tab 5 Thiết kế UI, wireframe và design system với cả nhóm | docs | — | Cao | TV4 | W0 | 3 | — |
| [T-151](https://github.com/cat1454/UD_NEXUS/issues/151) | Chốt hợp đồng và phân quyền NCKH | docs | R01, R02, R03, R04, R05, R06, R07, R08, R09, R10 | Cao | TV1 | W0 | 3 | — |

## Milestone 2 · MVP

**Tuần:** W1, W2 · **Hạn:** 2026-12-21 · **Tổng:** 73 task, 242,5 giờ

**Mục tiêu:** Luồng cuộc thi lõi chạy trên staging: đăng nhập OIDC, cổng cuộc thi, đơn vị tổ chức, lập đội, soạn và nộp bài, chấm điểm, công bố kết quả hai lớp.

**Điều kiện hoàn thành milestone:**

- E2E đăng nhập → lập đội → nộp bài → chấm → công bố chạy trong CI
- Staging cập nhật tự động từ develop

| Mã | Công việc | Label | Chức năng | Ưu tiên | Phụ trách | Tuần | Giờ | Phụ thuộc |
|---|---|---|---|---|---|---|---:|---|
| [T-008](https://github.com/cat1454/UD_NEXUS/issues/8) | Khởi tạo monorepo pnpm + Turborepo (web, realtime, worker, core, db), TypeScript strict, ESLint, Prettier | chore, be | — | Cao | TV1 | W1 | 3 | — |
| [T-009](https://github.com/cat1454/UD_NEXUS/issues/9) | Docker Compose: PostgreSQL, Redis, MinIO (S3), Mailpit, Web, Realtime, Worker và .env.example | chore, be | — | Cao | TV1 | W1 | 3 | T-008 |
| [T-010](https://github.com/cat1454/UD_NEXUS/issues/10) | CI GitHub Actions: install, lint, typecheck, migrate, build, test | chore, be | — | Cao | TV1 | W1 | 2,5 | T-008 |
| [T-011](https://github.com/cat1454/UD_NEXUS/issues/11) | Prisma schema nhóm tài khoản: universities, email_domains, users, auth_sessions, consent_records và seed ĐHĐN | chore, be | — | Cao | TV1 | W1 | 3 | T-009 |
| [T-012](https://github.com/cat1454/UD_NEXUS/issues/12) | Quy ước API: Zod, OpenAPI 3.1 tại /api/docs, lỗi có hint và correlationId, phân trang | chore, be | — | Cao | TV1 | W1 | 3,5 | T-008 |
| [T-013](https://github.com/cat1454/UD_NEXUS/issues/13) | Đăng nhập OIDC Google: PKCE, state, nonce, kiểm email_verified, đối chiếu tên miền | feature, be | G05 | Cao | TV1 | W1 | 4 | T-011, T-190 |
| [T-014](https://github.com/cat1454/UD_NEXUS/issues/14) | Đăng nhập giả lập cho dev/test và kiểm thử các ca lỗi OIDC Google | feature, be | G05 | Cao | TV1 | W1 | 2 | T-013 |
| [T-015](https://github.com/cat1454/UD_NEXUS/issues/15) | Phiên lưu phía máy chủ theo vai trò, đăng xuất, thu hồi khi khóa tài khoản, CSRF | feature, be | U01 | Cao | TV1 | W1 | 4 | T-013 |
| [T-016](https://github.com/cat1454/UD_NEXUS/issues/16) | Prisma schema cuộc thi và đội: organizer_units, organizer_members, competitions, rounds, rubric_criteria, teams, team_members | chore, be | — | Cao | TV2 | W1 | 3 | T-011 |
| [T-017](https://github.com/cat1454/UD_NEXUS/issues/17) | Fixture và test factory dùng chung (Vitest + PostgreSQL test) | chore, be | — | Cao | TV2 | W1 | 3 | T-011 |
| [T-018](https://github.com/cat1454/UD_NEXUS/issues/18) | API Cổng cuộc thi: danh sách, lọc theo đơn vị/trạng thái/lĩnh vực, phân trang, 4 chỉ số trên thẻ | feature, be | G01 | Cao | TV4 | W1 | 3,5 | T-016, T-012 |
| [T-019](https://github.com/cat1454/UD_NEXUS/issues/19) | API chi tiết cuộc thi: tóm lược 4 hạng mục, dòng thời gian vòng, lịch Phiên ghép đội | feature, be | G02 | Cao | TV4 | W1 | 2,5 | T-018 |
| [T-020](https://github.com/cat1454/UD_NEXUS/issues/20) | Xác minh email trường bằng OTP 6 số và khai báo Trường/MSSV dự phòng (U02) | feature, be | U02 | Cao | TV5 | W1 | 4 | T-015 |
| [T-021](https://github.com/cat1454/UD_NEXUS/issues/21) | Tạo đội, mã mời Crockford Base32 (XXX-XXX) và đường dẫn mời 128 bit | feature, be | U05 | Cao | TV2 | W1 | 4 | T-016 |
| [T-022](https://github.com/cat1454/UD_NEXUS/issues/22) | Gia nhập đội bằng mã hoặc đường dẫn: chuẩn hóa mã, giới hạn theo tài khoản và IP | feature, be | U06 | Cao | TV2 | W1 | 4 | T-021 |
| [T-023](https://github.com/cat1454/UD_NEXUS/issues/23) | Prisma schema chấm điểm & kết quả: invitations, judge_assignments, judge_conflicts, scores, score_items, competition_results, audit_logs, outbox_events | chore, be | — | Cao | TV1 | W1 | 3,5 | T-016, T-054 |
| [T-024](https://github.com/cat1454/UD_NEXUS/issues/24) | Máy trạng thái cuộc thi, bài nộp, kết quả trong packages/core | chore, be | — | Cao | TV3 | W1 | 3,5 | T-023 |
| [T-025](https://github.com/cat1454/UD_NEXUS/issues/25) | Đăng ký đơn vị tổ chức và quản lý thành viên BTC (Chủ trì/Cộng tác viên) | feature, be | B10 | Cao | TV3 | W1 | 4 | T-015 |
| [T-026](https://github.com/cat1454/UD_NEXUS/issues/26) | Thẩm định đơn vị tổ chức và xác minh tài khoản cá nhân (Admin) | feature, be | A01 | Cao | TV3 | W1 | 3 | T-025 |
| [T-027](https://github.com/cat1454/UD_NEXUS/issues/27) | Quản trị tên miền email, loại tài khoản và nhà cung cấp đăng nhập | feature, be | A02 | Trung bình | TV5 | W1 | 2,5 | T-011 |
| [T-028](https://github.com/cat1454/UD_NEXUS/issues/28) | Nhật ký kiểm toán chỉ ghi thêm: trigger chặn UPDATE/DELETE, chuỗi băm | chore, be | A04 | Cao | TV3 | W1 | 3,5 | T-023 |
| [T-029](https://github.com/cat1454/UD_NEXUS/issues/29) | Hàm bảo vệ phân quyền tái sử dụng: vai trò hệ thống + phạm vi đơn vị/cuộc thi | chore, be | N14 | Cao | TV1 | W1 | 3,5 | T-015 |
| [T-030](https://github.com/cat1454/UD_NEXUS/issues/30) | Khung Socket.IO + Redis adapter, xác thực bằng cookie phiên khi bắt tay | chore, be | — | Cao | TV1 | W1 | 4 | T-009 |
| [T-031](https://github.com/cat1454/UD_NEXUS/issues/31) | Khung BullMQ trên Worker: hàng đợi, delayed job, khởi động quét bù | chore, be | — | Cao | TV1 | W1 | 3,5 | T-009 |
| [T-032](https://github.com/cat1454/UD_NEXUS/issues/32) | Mẫu Outbox: ghi sự kiện trong transaction, Worker xử lý có thử lại, chống chạy trùng | chore, be | U12 | Cao | TV1 | W1 | 4 | T-031, T-023 |
| [T-033](https://github.com/cat1454/UD_NEXUS/issues/33) | Hàm checkTeamEligibility (QT3) trong packages/core | chore, be | U05 | Cao | TV4 | W1 | 2 | T-008 |
| [T-037](https://github.com/cat1454/UD_NEXUS/issues/37) | Design system: đưa tokens.css vào Tailwind, component nút, ô nhập, thẻ, huy hiệu trạng thái, bảng | chore, fe | — | Cao | TV1 | W1 | 4 | T-008, T-007 |
| [T-038](https://github.com/cat1454/UD_NEXUS/issues/38) | Component dùng chung: lỗi kèm hướng dẫn, trạng thái tải/trống/lỗi/không quyền, hộp thoại, đồng hồ đếm ngược | chore, fe | — | Cao | TV5 | W1 | 4 | T-037 |
| [T-039](https://github.com/cat1454/UD_NEXUS/issues/39) | Khung ứng dụng: layout mobile-first/desktop-first, điều hướng theo vai trò | chore, fe | — | Cao | TV1 | W1 | 3,5 | T-037 |
| [T-040](https://github.com/cat1454/UD_NEXUS/issues/40) | Trang đăng nhập và màn hình chấp thuận dữ liệu cá nhân | feature, fe | G05 | Cao | TV5 | W1 | 3 | T-039 |
| [T-041](https://github.com/cat1454/UD_NEXUS/issues/41) | Giao diện Cổng cuộc thi: danh sách, bộ lọc, thẻ 4 chỉ số | feature, fe | G01 | Cao | TV4 | W1 | 4 | T-018, T-039 |
| [T-042](https://github.com/cat1454/UD_NEXUS/issues/42) | Giao diện chi tiết cuộc thi: tóm lược, dòng thời gian, thể lệ thu gọn, 2 luồng đăng ký | feature, fe | G02 | Cao | TV4 | W1 | 3 | T-019 |
| [T-043](https://github.com/cat1454/UD_NEXUS/issues/43) | Thiết lập Playwright + axe cho E2E và kiểm tra tiếp cận trong CI | chore, be | — | Cao | TV3 | W1 | 3 | T-008 |
| [T-044](https://github.com/cat1454/UD_NEXUS/issues/44) | Thông báo trong ứng dụng và email qua Outbox; tùy chọn kênh nhận | feature, be | U12 | Cao | TV1 | W2 | 4 | T-032, T-020 |
| [T-047](https://github.com/cat1454/UD_NEXUS/issues/47) | Health live/ready và dừng an toàn cho Web, Realtime, Worker | chore, be | N15 | Trung bình | TV1 | W2 | 2 | T-009 |
| [T-048](https://github.com/cat1454/UD_NEXUS/issues/48) | Thiết lập Staging Server trên máy Ubuntu tự dựng (Docker Compose, Cloudflare Tunnel, Tailscale), tự triển khai từ develop | chore, be | — | Cao | TV1 | W2 | 4 | T-010, T-190 |
| [T-049](https://github.com/cat1454/UD_NEXUS/issues/49) | Header bảo mật và giới hạn tần suất dùng chung | chore, be | U01 | Cao | TV1 | W2 | 3 | T-015 |
| [T-050](https://github.com/cat1454/UD_NEXUS/issues/50) | Hồ sơ năng lực tự động tổng hợp (API + giao diện) | feature, be, fe | U03 | Trung bình | TV4 | W2 | 4 | T-015 |
| [T-051](https://github.com/cat1454/UD_NEXUS/issues/51) | Gia hạn 24 giờ có nhật ký kiểm toán và thông báo | feature, be | B04 | Cao | TV1 | W2 | 3 | T-028, T-044 |
| [T-052](https://github.com/cat1454/UD_NEXUS/issues/52) | Giao diện không gian đội: tạo đội, mời bằng mã XXX-XXX, gia nhập, khai báo trường | feature, fe | U02, U05, U06 | Cao | TV2 | W2 | 4 | T-022, T-039 |
| [T-053](https://github.com/cat1454/UD_NEXUS/issues/53) | Loại thành viên và chuyển Trưởng nhóm, kiểm lại QT3 | feature, be | U06 | Cao | TV2 | W2 | 3 | T-022, T-033 |
| [T-054](https://github.com/cat1454/UD_NEXUS/issues/54) | Prisma schema bài nộp: submissions, submission_versions, submission_links, submission_files | chore, be | — | Cao | TV2 | W1 | 2 | T-016 |
| [T-055](https://github.com/cat1454/UD_NEXUS/issues/55) | Soạn hồ sơ đa vòng: tự lưu cục bộ + máy chủ, lịch sử phiên bản, khôi phục | feature, be | U07 | Cao | TV2 | W2 | 4 | T-054 |
| [T-056](https://github.com/cat1454/UD_NEXUS/issues/56) | Khóa theo trường bằng Redis (TTL 60 giây, heartbeat) và sự kiện realtime | feature, be | U07 | Cao | TV1 | W2 | 3,5 | T-055, T-030 |
| [T-057](https://github.com/cat1454/UD_NEXUS/issues/57) | Kiểm tra liên kết chống SSRF: HTTPS, danh sách cho phép, chặn IP nội bộ, kiểm từng bước chuyển hướng, Drive | feature, be | N08 | Cao | TV2 | W2 | 4 | T-012 |
| [T-058](https://github.com/cat1454/UD_NEXUS/issues/58) | Danh sách kiểm tra tiền nộp và nộp chính thức theo giờ máy chủ | feature, be | U08 | Cao | TV2 | W2 | 4 | T-055, T-057, T-033 |
| [T-059](https://github.com/cat1454/UD_NEXUS/issues/59) | Tạo cuộc thi từ 3 biểu mẫu: tiêu chí, quy mô đội, lịch, đề bài và câu hỏi gợi mở | feature, be | B01 | Cao | TV3 | W2 | 4 | T-024, T-025 |
| [T-060](https://github.com/cat1454/UD_NEXUS/issues/60) | Quản trị cuộc thi và vòng thi, chuyển đội đi tiếp | feature, be | B02 | Cao | TV3 | W2 | 3,5 | T-059 |
| [T-061](https://github.com/cat1454/UD_NEXUS/issues/61) | Mời Giám khảo bằng đường dẫn dùng một lần và khai báo xung đột lợi ích | feature, be | B11, J01 | Cao | TV3 | W2 | 3,5 | T-023, T-044 |
| [T-062](https://github.com/cat1454/UD_NEXUS/issues/62) | Phân công tối thiểu 2 Giám khảo, tự loại COI và Cố vấn của đội | feature, be | B07 | Cao | TV3 | W2 | 3 | T-061 |
| [T-063](https://github.com/cat1454/UD_NEXUS/issues/63) | Chấm theo tiêu chí, khóa điểm và tính lại trung bình trong 1 transaction; BTC mở khóa có audit | feature, be | J02, J03 | Cao | TV3 | W2 | 4 | T-062 |
| [T-064](https://github.com/cat1454/UD_NEXUS/issues/64) | Tổng hợp xếp hạng, phá hòa theo thứ tự tiêu chí, lưu Kết quả Dự thảo | feature, be | B08 | Cao | TV3 | W2 | 3 | T-063 |
| [T-065](https://github.com/cat1454/UD_NEXUS/issues/65) | Công bố kết quả hai lớp nguyên tử và hẹn giờ | feature, be | B09 | Cao | TV1 | W2 | 4 | T-064, T-032 |
| [T-066](https://github.com/cat1454/UD_NEXUS/issues/66) | API kết quả bảo mật Lớp 2 và lựa chọn hậu cuộc thi | feature, be | U10 | Cao | TV2 | W2 | 3 | T-065 |
| [T-072](https://github.com/cat1454/UD_NEXUS/issues/72) | API giám sát đội theo nhóm trạng thái và gửi nhắc hạn | feature, be | B03 | Trung bình | TV1 | W2 | 3 | T-060, T-044 |
| [T-073](https://github.com/cat1454/UD_NEXUS/issues/73) | API bảng kết quả công khai (Lớp 1) | feature, be | G03 | Cao | TV1 | W2 | 2,5 | T-065 |
| [T-074](https://github.com/cat1454/UD_NEXUS/issues/74) | Giao diện soạn và nộp bài desktop-first: tự lưu, phiên bản, khóa trường, danh sách kiểm tra | feature, fe | U07, U08 | Cao | TV2 | W2 | 4 | T-055, T-038 |
| [T-075](https://github.com/cat1454/UD_NEXUS/issues/75) | Giao diện Cổng BTC: đăng ký đơn vị, tạo cuộc thi từ biểu mẫu | feature, fe | B10, B01 | Cao | TV5 | W2 | 4 | T-059, T-039 |
| [T-076](https://github.com/cat1454/UD_NEXUS/issues/76) | Giao diện quản trị cuộc thi, vòng thi, giám sát đội, gia hạn | feature, fe | B02, B03, B04 | Cao | TV3 | W2 | 3,5 | T-060, T-072, T-051 |
| [T-077](https://github.com/cat1454/UD_NEXUS/issues/77) | Bố cục 60/40: rà soát bài (BTC) và chấm điểm (Giám khảo) | feature, fe | B05, J03 | Cao | TV3 | W2 | 4 | T-063 |
| [T-078](https://github.com/cat1454/UD_NEXUS/issues/78) | Bảng kết quả công khai (Lớp 1) và trang kết quả của đội (Lớp 2) | feature, fe | G03, U10 | Cao | TV1 | W2 | 3,5 | T-073, T-066 |
| [T-079](https://github.com/cat1454/UD_NEXUS/issues/79) | API BTC xác minh sinh viên dùng email cá nhân | feature, be | B12 | Trung bình | TV5 | W2 | 2,5 | T-020, T-029 |
| [T-080](https://github.com/cat1454/UD_NEXUS/issues/80) | Giao diện Admin và BTC: thẩm định đơn vị, tên miền, xác minh sinh viên | feature, fe | A01, A02, B12 | Trung bình | TV5 | W2 | 3 | T-026, T-027, T-079 |
| [T-081](https://github.com/cat1454/UD_NEXUS/issues/81) | E2E luồng lõi: đăng nhập → lập đội → nộp bài → chấm → công bố | chore, be | — | Cao | TV5 | W2 | 3 | T-043, T-058, T-065, T-040, T-052, T-074, T-185, T-183, T-186, T-077, T-184, T-078 |
| [T-152](https://github.com/cat1454/UD_NEXUS/issues/152) | Thiết kế migration đề tài và thành viên | feature, be | R01, R02, R08 | Cao | TV3 | W1 | 4 | T-151, T-016 |
| [T-153](https://github.com/cat1454/UD_NEXUS/issues/153) | Tạo và sửa thuyết minh | feature, be | R01 | Cao | TV2 | W1 | 4 | T-152, T-012, T-029 |
| [T-154](https://github.com/cat1454/UD_NEXUS/issues/154) | Tuyển cộng sự theo đề tài | feature, be | R02 | Cao | TV4 | W2 | 3 | T-152 |
| [T-183](https://github.com/cat1454/UD_NEXUS/issues/183) | Giao diện Hội đồng chấm: mời Giám khảo, phân công bài, hạn chấm và mở khóa bảng điểm (SC-28) | feature, fe | B11, B07 | Cao | TV2 | W2 | 4 | T-063, T-039 |
| [T-184](https://github.com/cat1454/UD_NEXUS/issues/184) | Giao diện tổng hợp và công bố kết quả hai lớp: xếp hạng, xem trước, công bố ngay hoặc hẹn giờ (SC-29) | feature, fe | B08, B09 | Cao | TV1 | W2 | 4 | T-065, T-039 |
| [T-185](https://github.com/cat1454/UD_NEXUS/issues/185) | Giao diện Giám khảo khai báo xung đột lợi ích trước khi nhận phân công (SC-31) | feature, fe | J01 | Cao | TV4 | W2 | 2 | T-061, T-039 |
| [T-186](https://github.com/cat1454/UD_NEXUS/issues/186) | Giao diện danh sách bài dự thi được phân công cho Giám khảo (SC-32) | feature, fe | J02 | Cao | TV5 | W2 | 2,5 | T-063, T-039 |
| [T-190](https://github.com/cat1454/UD_NEXUS/issues/190) | Chuẩn bị OAuth Google cho local và staging, tên miền staging trên Cloudflare và bí mật trên GitHub Environments | chore, be | — | Cao | TV1 | W1 | 1,5 | — |
| [T-277](https://github.com/cat1454/UD_NEXUS/issues/277) | Đặt reverse proxy nginx (OpenResty) sau cloudflared trên Staging để chạy thử cấu hình proxy ĐHĐN | chore, be | — | Trung bình | TV1 | W2 | 1,5 | T-048 |

## Milestone 3 · Mở rộng & Realtime

**Tuần:** W1, W2, W3, W4 · **Hạn:** 2027-01-04 · **Tổng:** 90 task, 301 giờ

**Mục tiêu:** Phiên ghép đội (phòng 1-1, Đội–ứng viên), kiểm duyệt, Bảng tin và kênh kết nối, cố vấn, tải tệp, chứng nhận, Excel, thống kê, thông báo đa kênh, vòng đời đề tài NCKH và chuyển tiếp Lab-to-Market.

**Điều kiện hoàn thành milestone:**

- Kiểm thử tải 1.000 kết nối, p95 < 500 ms
- Đủ 65 chức năng trong đặc tả (gồm NCKH & Lab-to-Market; Zalo OA/ZNS tùy chọn)
- Mỗi QT (QT1–QT17) có ca hợp lệ và ca vi phạm

| Mã | Công việc | Label | Chức năng | Ưu tiên | Phụ trách | Tuần | Giờ | Phụ thuộc |
|---|---|---|---|---|---|---|---:|---|
| [T-034](https://github.com/cat1454/UD_NEXUS/issues/34) | Prisma schema Phiên ghép đội: drop_sessions … saved_connections | chore, be | — | Cao | TV1 | W1 | 3 | T-016 |
| [T-035](https://github.com/cat1454/UD_NEXUS/issues/35) | Hàm thuần ghép phòng 1-1 và Đội–ứng viên kèm bộ ca kiểm thử | feature, be | N02 | Cao | TV1 | W1 | 4 | T-006, T-008 |
| [T-036](https://github.com/cat1454/UD_NEXUS/issues/36) | Cổng lọc nhận định theo quy tắc (độ dài, trùng lặp, chép đề, ngôn từ, SĐT, liên kết) | feature, be | N01 | Cao | TV1 | W2 | 3,5 | T-008 |
| [T-045](https://github.com/cat1454/UD_NEXUS/issues/45) | Trích xuất dữ liệu cá nhân qua Worker | feature, be | U04 | Trung bình | TV1 | W4 | 3 | T-032, T-070, T-100, T-103, T-104 |
| [T-046](https://github.com/cat1454/UD_NEXUS/issues/46) | Yêu cầu xóa/ẩn danh hóa tài khoản, giữ toàn vẹn tham chiếu | feature, be | U04 | Trung bình | TV1 | W4 | 3,5 | T-045 |
| [T-067](https://github.com/cat1454/UD_NEXUS/issues/67) | API đăng ký phiên (cá nhân/đội), viết sẵn nhận định, chọn mảng mạnh/mảng cần | feature, be | N01 | Cao | TV1 | W2 | 4 | T-034, T-036 |
| [T-068](https://github.com/cat1454/UD_NEXUS/issues/68) | Worker chuyển trạng thái phiên và chạy ghép phòng, xử lý người lẻ và ưu tiên đợt sau | feature, be | N02 | Cao | TV1 | W2 | 4 | T-035, T-031 |
| [T-069](https://github.com/cat1454/UD_NEXUS/issues/69) | Phiên thử cho BTC/Admin mở ngay (is_trial) để demo và E2E | feature, be | N01 | Cao | TV1 | W2 | 2,5 | T-068 |
| [T-070](https://github.com/cat1454/UD_NEXUS/issues/70) | Phòng thảo luận realtime: vào phòng, tin nhắn, đồng hồ máy chủ, bí danh | feature, be | N03 | Cao | TV1 | W2 | 4 | T-030, T-068 |
| [T-071](https://github.com/cat1454/UD_NEXUS/issues/71) | Bảo lưu 60 giây khi mất kết nối, kết thúc sớm, câu hỏi gợi mở khi im lặng 90 giây, ghim | feature, be | N03 | Cao | TV1 | W2 | 4 | T-070 |
| [T-082](https://github.com/cat1454/UD_NEXUS/issues/82) | Nhật ký có cấu trúc và Correlation ID xuyên HTTP và WebSocket | chore, be | N13 | Trung bình | TV1 | W3 | 3 | T-012, T-030 |
| [T-083](https://github.com/cat1454/UD_NEXUS/issues/83) | Tải tệp dự thi: kiểm chữ ký tệp, đổi tên ngẫu nhiên, lưu kho S3-compatible (MinIO/R2) | feature, be | N09 | Trung bình | TV2 | W3 | 4 | T-054 |
| [T-084](https://github.com/cat1454/UD_NEXUS/issues/84) | Quét mã độc ClamAV trên Worker và trả tệp an toàn | feature, be | N09 | Trung bình | TV2 | W3 | 3 | T-083, T-031 |
| [T-085](https://github.com/cat1454/UD_NEXUS/issues/85) | Web Push (PWA) và chọn lọc 4 sự kiện cho sinh viên | feature, be | N12 | Trung bình | TV1 | W3 | 4 | T-044 |
| [T-086](https://github.com/cat1454/UD_NEXUS/issues/86) | Tác vụ dọn dữ liệu hằng đêm: tin nhắn quá 90 ngày (trừ bằng chứng) | chore, be | U04 | Trung bình | TV1 | W3 | 3 | T-031, T-034, T-101 |
| [T-087](https://github.com/cat1454/UD_NEXUS/issues/87) | Hạ tầng kiểm thử tải k6: 1.000 kết nối WebSocket vào phiên thử | chore, be | N03 | Cao | TV1 | W3 | 4 | T-048, T-070 |
| [T-088](https://github.com/cat1454/UD_NEXUS/issues/88) | Kiểm tra lại liên kết trước khi chấm và quy trình 24 giờ sửa đường dẫn | feature, be | N08 | Cao | TV2 | W3 | 3,5 | T-058, T-032 |
| [T-089](https://github.com/cat1454/UD_NEXUS/issues/89) | Tích hợp tải tệp vào biểu mẫu nộp bài và danh sách kiểm tra | feature, be | N09, U08 | Trung bình | TV2 | W3 | 3 | T-083 |
| [T-090](https://github.com/cat1454/UD_NEXUS/issues/90) | E2E: kiểm tra liên kết, nộp nhiều phiên bản, sửa đường dẫn 24 giờ | chore, be | — | Trung bình | TV2 | W3 | 3 | T-088 |
| [T-091](https://github.com/cat1454/UD_NEXUS/issues/91) | Sửa lỗi MVP sau review cuối Milestone 2 | chore, be | — | Cao | TV2 | W3 | 4 | T-081 |
| [T-092](https://github.com/cat1454/UD_NEXUS/issues/92) | Cấu hình chế độ cố vấn và mời Cố vấn | feature, be | B06 | Trung bình | TV5 | W3 | 3 | T-060, T-044 |
| [T-093](https://github.com/cat1454/UD_NEXUS/issues/93) | Khung giờ cố vấn và biên bản góp ý (API + UI) | feature, be, fe | J04, J05 | Trung bình | TV5 | W3 | 4 | T-092 |
| [T-094](https://github.com/cat1454/UD_NEXUS/issues/94) | Đặt lịch cố vấn theo khung giờ, hạn mức buổi, xem góp ý (API + UI) | feature, be, fe | U09 | Trung bình | TV4 | W3 | 4 | T-093 |
| [T-095](https://github.com/cat1454/UD_NEXUS/issues/95) | Xem danh tính bắt buộc lý do, ghi audit; giao diện tra cứu nhật ký kiểm toán | feature, be, fe | A03, A04 | Cao | TV3 | W3 | 4 | T-028, T-101 |
| [T-096](https://github.com/cat1454/UD_NEXUS/issues/96) | Thống kê chỉ số và ma trận kết nối liên trường | feature, be | N11 | Trung bình | TV3 | W3 | 4 | T-065 |
| [T-097](https://github.com/cat1454/UD_NEXUS/issues/97) | Xuất Excel cấp trường bằng ExcelJS, chống chèn công thức | feature, be | N10 | Trung bình | TV3 | W3 | 3 | T-065 |
| [T-098](https://github.com/cat1454/UD_NEXUS/issues/98) | Lựa chọn cuối phiên, kết quả = lựa chọn thấp hơn, lập đội/thêm ứng viên | feature, be | N04 | Cao | TV1 | W3 | 4 | T-071, T-033 |
| [T-099](https://github.com/cat1454/UD_NEXUS/issues/99) | Lập đội/nhận ứng viên từ phòng vào Không gian đội; Thẻ tổng kết thành bản nháp đầu | feature, be | N04 | Cao | TV2 | W3 | 3,5 | T-098, T-055, T-034 |
| [T-100](https://github.com/cat1454/UD_NEXUS/issues/100) | Kênh kết nối 7 ngày sau phiên và Thẻ tổng kết riêng tư | feature, be | N04 | Cao | TV1 | W3 | 3,5 | T-098 |
| [T-101](https://github.com/cat1454/UD_NEXUS/issues/101) | Báo cáo vi phạm, chặn bí danh, tự tạm ẩn khi đủ 3 báo cáo, khiếu nại (API) | feature, be | U11 | Cao | TV3 | W3 | 4 | T-070 |
| [T-102](https://github.com/cat1454/UD_NEXUS/issues/102) | Hàng đợi kiểm duyệt, chế tài phân bậc, giải quyết khiếu nại | feature, be | A03 | Cao | TV3 | W3 | 4 | T-101, T-028 |
| [T-103](https://github.com/cat1454/UD_NEXUS/issues/103) | Bảng tin: đăng bài, bình luận 4 nhãn, đánh giá nhanh, bí danh theo bài, lọc nội dung | feature, be | N05 | Trung bình | TV1 | W3 | 4 | T-029 |
| [T-104](https://github.com/cat1454/UD_NEXUS/issues/104) | Yêu cầu kết nối hai chiều, chấp nhận, kênh 72 giờ, tối đa 5 kênh mỗi bài | feature, be | N06 | Trung bình | TV1 | W3 | 4 | T-103, T-030 |
| [T-105](https://github.com/cat1454/UD_NEXUS/issues/105) | Giao diện đăng ký Phiên ghép đội: cá nhân/đội, viết sẵn nhận định | feature, fe | N01 | Cao | TV1 | W3 | 3,5 | T-067 |
| [T-106](https://github.com/cat1454/UD_NEXUS/issues/106) | Giao diện phòng thảo luận 8 phút: chat, đồng hồ, tin nhắn Hệ thống, ghim | feature, fe | N03 | Cao | TV1 | W3 | 4 | T-071 |
| [T-107](https://github.com/cat1454/UD_NEXUS/issues/107) | Giao diện lựa chọn cuối phiên cho 2 kiểu phòng và kết quả | feature, fe | N04 | Cao | TV1 | W3 | 3 | T-098 |
| [T-108](https://github.com/cat1454/UD_NEXUS/issues/108) | Giao diện báo cáo vi phạm, chặn bí danh, khiếu nại | feature, fe | U11 | Trung bình | TV4 | W3 | 3 | T-101 |
| [T-109](https://github.com/cat1454/UD_NEXUS/issues/109) | Giao diện hàng đợi kiểm duyệt (Admin) | feature, fe | A03 | Trung bình | TV3 | W3 | 3 | T-102, T-095 |
| [T-110](https://github.com/cat1454/UD_NEXUS/issues/110) | Trung tâm thông báo và tùy chọn kênh nhận | feature, fe | U12 | Trung bình | TV4 | W3 | 3 | T-044 |
| [T-111](https://github.com/cat1454/UD_NEXUS/issues/111) | Kênh Zalo OA/ZNS (tùy chọn, chỉ làm khi còn thời gian) | feature, be | N12 | Thấp | TV1 | W4 | 3 | T-044 |
| [T-112](https://github.com/cat1454/UD_NEXUS/issues/112) | Rà soát bảo mật OWASP: SSRF, IDOR, lộ danh tính, bí mật, giới hạn tần suất | chore, be | — | Cao | TV1 | W4 | 4 | T-049 |
| [T-113](https://github.com/cat1454/UD_NEXUS/issues/113) | Sao lưu pg_dump hằng đêm và diễn tập khôi phục | chore, be | — | Cao | TV1 | W4 | 3 | T-048 |
| [T-114](https://github.com/cat1454/UD_NEXUS/issues/114) | Tiếp nhận máy chủ ĐHĐN, triển khai Production (Docker Compose + Reverse Proxy) và runbook | chore, be | — | Cao | TV1 | W4 | 4 | T-113, T-112 |
| [T-115](https://github.com/cat1454/UD_NEXUS/issues/115) | Giao diện Trưởng nhóm đăng ký đội vào Phiên ghép đội | feature, fe | N01 | Trung bình | TV4 | W4 | 3 | T-067, T-052 |
| [T-116](https://github.com/cat1454/UD_NEXUS/issues/116) | E2E Phiên ghép đội cho 2 kiểu phòng với đồng hồ giả lập | chore, be | — | Cao | TV2 | W4 | 4 | T-098, T-069 |
| [T-117](https://github.com/cat1454/UD_NEXUS/issues/117) | Sửa lỗi tồn đọng luồng đội và nộp bài | chore, be | — | Trung bình | TV2 | W4 | 4 | T-090 |
| [T-118](https://github.com/cat1454/UD_NEXUS/issues/118) | Chứng nhận thành tích kết xuất phía máy chủ (phông tiếng Việt) | feature, be | N10 | Trung bình | TV3 | W4 | 4 | T-065 |
| [T-119](https://github.com/cat1454/UD_NEXUS/issues/119) | E2E: tạo cuộc thi → phân công → chấm → công bố → xuất Excel | chore, be | — | Cao | TV3 | W4 | 3 | T-065, T-043 |
| [T-120](https://github.com/cat1454/UD_NEXUS/issues/120) | Ma trận kiểm thử QT1–QT17 và bổ sung ca còn thiếu | chore, be | N16 | Cao | TV3 | W4 | 4 | T-081 |
| [T-121](https://github.com/cat1454/UD_NEXUS/issues/121) | Dữ liệu mẫu demo ĐHĐN: cuộc thi, đội, bài nộp, kết quả, bài đăng | chore, be | — | Cao | TV3 | W4 | 4 | T-065, T-103 |
| [T-122](https://github.com/cat1454/UD_NEXUS/issues/122) | Chọn Xem danh tính trên kênh Bảng tin và lưu liên hệ | feature, be | N07 | Trung bình | TV1 | W4 | 3 | T-104 |
| [T-123](https://github.com/cat1454/UD_NEXUS/issues/123) | Khởi tạo đội từ liên hệ đã định danh trên Bảng tin | feature, be | N07 | Trung bình | TV2 | W4 | 3 | T-122 |
| [T-124](https://github.com/cat1454/UD_NEXUS/issues/124) | Tối ưu realtime theo kết quả kiểm thử tải | chore, be | N03 | Cao | TV1 | W4 | 4 | T-087 |
| [T-125](https://github.com/cat1454/UD_NEXUS/issues/125) | E2E Bảng tin và kênh trao đổi | chore, be | — | Trung bình | TV4 | W4 | 3 | T-122 |
| [T-126](https://github.com/cat1454/UD_NEXUS/issues/126) | Giao diện kênh trao đổi Bảng tin và Xem danh tính | feature, fe | N06, N07 | Trung bình | TV1 | W4 | 4 | T-104 |
| [T-127](https://github.com/cat1454/UD_NEXUS/issues/127) | Giao diện Bảng tin và trích đoạn cho khách | feature, fe | N05, G04 | Trung bình | TV4 | W4 | 4 | T-103 |
| [T-128](https://github.com/cat1454/UD_NEXUS/issues/128) | Kiểm thử tiếp cận WCAG 2.2 các luồng chính và sửa lỗi | chore, fe | — | Cao | TV5 | W4 | 4 | T-106, T-074 |
| [T-129](https://github.com/cat1454/UD_NEXUS/issues/129) | Giao diện thống kê và ma trận liên trường | feature, fe | N11 | Thấp | TV5 | W4 | 3 | T-096 |
| [T-130](https://github.com/cat1454/UD_NEXUS/issues/130) | PWA manifest và service worker cho Web Push | feature, fe | N12 | Thấp | TV1 | W4 | 3 | T-085 |
| [T-155](https://github.com/cat1454/UD_NEXUS/issues/155) | Gửi và xác nhận hướng dẫn | feature, be | R03, R04 | Cao | TV2 | W3 | 4 | T-153 |
| [T-156](https://github.com/cat1454/UD_NEXUS/issues/156) | Duyệt tại đơn vị chủ trì | feature, be | R05 | Cao | TV3 | W3 | 4 | T-155 |
| [T-157](https://github.com/cat1454/UD_NEXUS/issues/157) | Lưu báo cáo, kết luận và lịch sử | feature, be | R06, R07 | Cao | TV1 | W3 | 3 | T-152 |
| [T-158](https://github.com/cat1454/UD_NEXUS/issues/158) | Nộp tổng kết và ghi nghiệm thu | feature, be | R06, R07 | Cao | TV2 | W4 | 4 | T-156, T-157 |
| [T-159](https://github.com/cat1454/UD_NEXUS/issues/159) | Tra cứu đề tài theo quyền | feature, be | R08 | Cao | TV3 | W4 | 3 | T-158 |
| [T-160](https://github.com/cat1454/UD_NEXUS/issues/160) | Tạo ràng buộc nguồn–đích | feature, be | R09, R10 | Cao | TV1 | W3 | 3 | T-152 |
| [T-161](https://github.com/cat1454/UD_NEXUS/issues/161) | Chuyển đề tài sang dự án thi | feature, be | R09 | Cao | TV1 | W4 | 4 | T-160 |
| [T-162](https://github.com/cat1454/UD_NEXUS/issues/162) | Chuyển dự án thi sang đề cương | feature, be | R10 | Cao | TV3 | W4 | 3 | T-160 |
| [T-163](https://github.com/cat1454/UD_NEXUS/issues/163) | Nối thao tác hai chiều vào trang hồ sơ | feature, fe | R09, R10 | Cao | TV1 | W4 | 2 | T-161, T-162 |
| [T-164](https://github.com/cat1454/UD_NEXUS/issues/164) | Hoàn thiện giao diện nộp và xét duyệt | feature, fe | R01, R02, R03, R04, R05, R06, R07, R08 | Cao | TV1 | W4 | 4 | T-154, T-158, T-159 |
| [T-187](https://github.com/cat1454/UD_NEXUS/issues/187) | Giao diện quyền dữ liệu cá nhân: chấp thuận, tải bản sao, yêu cầu xóa tài khoản (SC-07) | feature, fe | U04 | Trung bình | TV5 | W4 | 3 | T-046, T-039 |
| [T-332](https://github.com/cat1454/UD_NEXUS/issues/332) | Tích hợp xét chọn và phê duyệt kết quả Hội đồng theo vòng | feature, be, fe | J06, B08, B09 | Cao | TV1 | W4 | 1 | T-065 |
| [T-333](https://github.com/cat1454/UD_NEXUS/issues/333) | Thống nhất quy tắc xét chọn của Hội đồng | docs | B08 | Cao | TV1 | W3 | 3 | T-064 |
| [T-334](https://github.com/cat1454/UD_NEXUS/issues/334) | Lưu phân công Trưởng BGK và phiên bản xét duyệt | feature, be | J06 | Cao | TV3 | W3 | 3 | T-333, T-023 |
| [T-335](https://github.com/cat1454/UD_NEXUS/issues/335) | Kiểm tra ngoại lệ thứ hạng theo vòng | feature, be | B08 | Cao | TV2 | W4 | 3 | T-333 |
| [T-336](https://github.com/cat1454/UD_NEXUS/issues/336) | Trình và xác nhận dự thảo Hội đồng | feature, be | J06, B08 | Cao | TV3 | W4 | 3 | T-334, T-335, T-062 |
| [T-337](https://github.com/cat1454/UD_NEXUS/issues/337) | Kiểm tra phê duyệt khi công bố và đi tiếp | feature, be | B09, B02 | Cao | TV2 | W4 | 3 | T-336, T-065, T-060 |
| [T-338](https://github.com/cat1454/UD_NEXUS/issues/338) | Tích hợp Hội đồng vào quản trị cuộc thi | feature, fe | B01, B07, B08 | Cao | TV1 | W4 | 3 | T-336, T-183, T-184 |
| [T-339](https://github.com/cat1454/UD_NEXUS/issues/339) | Xét duyệt của Trưởng BGK và thông tin thể lệ | feature, fe | J06, G02 | Cao | TV2 | W4 | 3 | T-336 |
| [T-340](https://github.com/cat1454/UD_NEXUS/issues/340) | Nghiệm thu xét chọn nhiều vòng | feature, be, fe | B08, B09, J06, G03, U10 | Cao | TV5 | W4 | 2,5 | T-337, T-338, T-339, T-078 |
| T-419 | Liên trường là tùy chọn: mặc định tắt khi tạo cuộc thi và sửa câu chữ | feature, be, fe | B01, U05 | Cao | TV2 | W3 | 2 | T-059, T-075 |
| T-420 | Trang chủ sau đăng nhập tại /home, mở bằng logo và tên thương hiệu | feature, fe | — | Cao | TV4 | W3 | 3 | T-039, T-052 |
| T-421 | API chia nhóm và lưu trữ cuộc thi theo đơn vị, lĩnh vực, năm | feature, be | G01 | Cao | TV5 | W3 | 3 | T-018, T-065 |
| T-422 | Giao diện chia nhóm và tab Đã tổ chức trên Cổng cuộc thi | feature, fe | G01 | Cao | TV4 | W3 | 2 | T-421, T-041 |
| T-423 | CSDL và API tin tuyển thành viên của đội | feature, be | U05 | Cao | TV1 | W3 | 4 | T-021 |
| T-424 | API gửi, rút và duyệt đơn đăng ký vào đội | feature, be | U06 | Cao | TV1 | W3 | 4 | T-423, T-022, T-044 |
| T-425 | Giao diện danh sách đội đang tuyển và đăng tin tuyển thành viên | feature, fe | U05 | Cao | TV1 | W3 | 3 | T-423, T-042, T-052 |
| T-426 | Giao diện nộp đơn và duyệt đơn đăng ký vào đội | feature, fe | U06 | Cao | TV4 | W4 | 2,5 | T-424, T-425 |
| T-427 | API thống kê cuộc thi theo thời gian và đơn vị | feature, be | N11 | Trung bình | TV5 | W3 | 3 | T-096 |
| T-428 | Giao diện thống kê theo năm và đơn vị | feature, fe | N11 | Trung bình | TV1 | W4 | 1,5 | T-427, T-129 |
| T-429 | Trang giới thiệu gói trả phí dành cho doanh nghiệp | feature, fe | — | Trung bình | TV5 | W3 | 2 | T-039 |

## Milestone 4 · Ổn định & Demo

**Tuần:** W5 · **Hạn:** 2027-01-09 · **Tổng:** 23 task, 76,5 giờ

**Mục tiêu:** Đóng băng tính năng, sửa lỗi, kiểm thử chấp nhận, diễn tập và demo ngày 09/01/2027.

**Điều kiện hoàn thành milestone:**

- Bản v1.0.0 chạy trên production
- Biên bản kiểm thử chấp nhận và kịch bản demo

| Mã | Công việc | Label | Chức năng | Ưu tiên | Phụ trách | Tuần | Giờ | Phụ thuộc |
|---|---|---|---|---|---|---|---:|---|
| [T-131](https://github.com/cat1454/UD_NEXUS/issues/131) | Đóng băng tính năng, phát hành v1.0.0 lên production, CHANGELOG | chore, be | — | Cao | TV1 | W5 | 3 | T-114 |
| [T-132](https://github.com/cat1454/UD_NEXUS/issues/132) | Trực sự cố và sửa lỗi trước demo | chore, be | — | Cao | TV1 | W5 | 4 | T-131 |
| [T-133](https://github.com/cat1454/UD_NEXUS/issues/133) | Hướng dẫn cài đặt và chạy dự án trong README | docs | — | Trung bình | TV4 | W5 | 2 | — |
| [T-134](https://github.com/cat1454/UD_NEXUS/issues/134) | Báo cáo chỉ số từ dữ liệu demo và hướng dẫn sử dụng cho BTC | docs | — | Trung bình | TV3 | W5 | 3 | T-096, T-121 |
| [T-135](https://github.com/cat1454/UD_NEXUS/issues/135) | Diễn tập phiên thử với từ 20 người dùng thật | chore, be | — | Cao | TV2 | W5 | 3 | T-124, T-131 |
| [T-136](https://github.com/cat1454/UD_NEXUS/issues/136) | Sửa lỗi realtime sau diễn tập | chore, be | — | Cao | TV1 | W5 | 4 | T-135 |
| [T-137](https://github.com/cat1454/UD_NEXUS/issues/137) | Kiểm thử chấp nhận theo tiêu chí nghiệm thu của đặc tả | chore, be | — | Cao | TV5 | W5 | 4 | T-131 |
| [T-138](https://github.com/cat1454/UD_NEXUS/issues/138) | Sửa lỗi sau kiểm thử chấp nhận: đội và nộp bài | chore, be | — | Cao | TV2 | W5 | 4 | T-137 |
| [T-139](https://github.com/cat1454/UD_NEXUS/issues/139) | Sửa lỗi sau kiểm thử chấp nhận: BTC và chấm điểm | chore, be | — | Cao | TV3 | W5 | 4 | T-137 |
| [T-140](https://github.com/cat1454/UD_NEXUS/issues/140) | Kịch bản demo 09/01/2027, slide và video dự phòng | docs | — | Cao | TV5 | W5 | 3 | T-121 |
| [T-165](https://github.com/cat1454/UD_NEXUS/issues/165) | Kiểm thử nghiệm thu đề tài | chore, be, fe | R01, R02, R03, R04, R05, R06, R07, R08 | Cao | TV5 | W5 | 3 | T-164 |
| [T-166](https://github.com/cat1454/UD_NEXUS/issues/166) | Kiểm thử chuyển tiếp Lab-to-Market | chore, be, fe | R09, R10 | Cao | TV3 | W5 | 3 | T-163 |
| T-430 | Chốt cây đơn vị Đoàn – Hội – CLB và ma trận quyền toàn hệ thống | docs | N14 | Cao | TV1 | W5 | 2 | T-029 |
| T-431 | CSDL và API cây đơn vị tổ chức theo cấp quản lý | feature, be | B10, N14 | Cao | TV1 | W5 | 4 | T-430, T-025 |
| T-432 | Duyệt đơn vị và xem số liệu theo cấp quản lý | feature, be | A01, N11, N14 | Cao | TV1 | W5 | 4 | T-431, T-026, T-427 |
| T-433 | Giao diện cây đơn vị, chọn đơn vị quản lý và hàng chờ duyệt | feature, fe | A01, B10 | Cao | TV1 | W5 | 3 | T-432, T-075, T-080 |
| T-434 | Cấp và thu hồi quyền Quản trị ĐHĐN | feature, be, fe | A01, N14 | Cao | TV1 | W5 | 3 | T-430, T-028, T-015 |
| T-435 | CSDL và hàm bảo vệ quyền BTC theo từng cuộc thi | feature, be | B10, N14 | Cao | TV1 | W5 | 4 | T-430, T-029 |
| T-436 | Áp quyền theo cuộc thi cho API cấu hình, vòng thi, đội và lời mời | feature, be | B01, B02, B03, B11, N14 | Cao | TV1 | W5 | 4 | T-435 |
| T-437 | Áp quyền theo cuộc thi cho phân công chấm, kết quả và xuất dữ liệu | feature, be | B07, B08, B09, N14 | Cao | TV3 | W5 | 4 | T-435 |
| T-438 | API chỉ định Chủ trì và mời Cộng tác viên cho cuộc thi | feature, be | B10, N14 | Cao | TV1 | W5 | 3 | T-435, T-025 |
| T-439 | Giao diện Ban Tổ Chức của cuộc thi | feature, fe | B10 | Cao | TV3 | W5 | 3 | T-436, T-437, T-438 |
| T-440 | Email liên hệ riêng của cuộc thi | feature, be, fe | B01, G02 | Cao | TV4 | W5 | 2,5 | — |
