# 06 · Quyết định kỹ thuật, tradeoff và rủi ro

Mỗi quyết định dưới đây ghi theo dạng ADR (Architecture Decision Record) rút gọn: bối cảnh, các phương án, lựa chọn, cái được và cái mất. Muốn đổi một quyết định đã chốt thì mở PR thêm mục mới thay thế mục cũ, không sửa đè.

## Quyết định đã chốt

### ADR-01 · Next.js cho Web, dịch vụ Realtime và Worker tách riêng

- **Bối cảnh:** Route Handler của Next.js App Router không giữ được kết nối WebSocket; hệ thống còn cần tác vụ nền (hẹn giờ công bố, hết hạn 72 giờ/7 ngày, phiên 20:00).
- **Phương án:** (a) Next.js + custom server gộp tất cả · (b) NestJS làm toàn bộ backend, Next.js chỉ làm giao diện · (c) Next.js cho Web và API, thêm tiến trình Realtime (Socket.IO) và Worker (BullMQ) riêng, dùng chung `packages/core`.
- **Chọn (c).** Được: giữ được Next.js mà nhóm đã chọn, mỗi tiến trình mở rộng và khởi động lại độc lập, Phiên ghép đội lỗi không kéo sập trang web. Mất: phải quản lý 3 tiến trình và chia sẻ code qua monorepo.

### ADR-02 · Monorepo pnpm + Turborepo

- **Phương án:** 1 repo nhiều gói · nhiều repo riêng.
- **Chọn monorepo.** Được: schema Prisma, lược đồ Zod, quy tắc QT dùng chung, một PR sửa được cả API lẫn giao diện. Mất: CI chạy lâu hơn (Turborepo cache giảm bớt).

### ADR-03 · PostgreSQL ở mọi môi trường

- **Phương án:** SQLite khi phát triển, PostgreSQL khi chạy thật · PostgreSQL ở mọi nơi.
- **Chọn PostgreSQL ở mọi nơi.** Được: không vướng khác biệt giữa hai CSDL (khóa dòng, kiểu dữ liệu, ghi đồng thời), test sát thực tế. Mất: máy cá nhân phải chạy Docker.

### ADR-04 · Redis + BullMQ cho hàng đợi

- **Phương án:** cron trong tiến trình web · pg-boss (hàng đợi trên PostgreSQL) · BullMQ trên Redis.
- **Chọn BullMQ.** Redis vốn đã cần cho Socket.IO adapter, khóa chỉnh sửa theo trường và giới hạn tần suất, nên thêm hàng đợi không tốn thêm hạ tầng. Mất: thêm một dịch vụ phải sao lưu và giám sát.

### ADR-05 · Không dùng AI ở phiên bản 1.0

- **Phương án:** dùng LLM để lọc nhận định, chấm 4 trục, điều phối thảo luận · dùng quy tắc xác định.
- **Chọn quy tắc xác định.** Được: không tốn chi phí API, không phải chuyển dữ liệu ra nước ngoài, kết quả tái lập được, dễ test. Mất: lọc nội dung kém tinh hơn (kể cả khả năng false positive / false negative ở bộ lọc PII theo quy tắc); sinh viên phải tự chọn mảng mạnh.
- **Quy ước mã `DUPLICATE` ở cổng lọc nhận định (`T-036`, API-46/API-47):** giữ đúng 5 mã trong CHECK của `drop_registrations.reject_reason` (`TOO_SHORT`, `DUPLICATE`, `COPIED_PROMPT`, `INAPPROPRIATE`, `PERSONAL_INFO`); trong đó `DUPLICATE` bao gồm cả hai trường hợp: (1) trùng nguyên văn (sau chuẩn hóa) với nhận định của người khác trong cùng phiên, và (2) nội dung tự lặp/độn ký tự, cụm lặp hoặc quá ít từ khác nhau. Các task API và thông báo giao diện sau thống nhất giải thích cả hai trường hợp này cho người dùng.

### ADR-06 · Khóa chỉnh sửa theo trường thay vì soạn thảo cộng tác thời gian thực

- **Phương án:** CRDT/Yjs (nhiều người gõ cùng một ô) · khóa từng trường có thời hạn.
- **Chọn khóa theo trường.** Được: đơn giản, đúng với đặc tả QT7, không cần hạ tầng đồng bộ văn bản. Mất: hai người không sửa cùng một ô cùng lúc được.

### ADR-07 · Phiên đăng nhập lưu phía máy chủ thay vì JWT

- **Chọn phiên phía máy chủ.** Được: thu hồi được tức thời khi đăng xuất hoặc khóa tài khoản, thời hạn khác nhau theo vai trò. Mất: mỗi yêu cầu đọc thêm một lần CSDL hoặc Redis.

### ADR-08 · Mẫu Outbox cho thông báo và chứng nhận

- **Chọn Outbox.** Gửi email hay kết xuất ảnh không nằm trong giao dịch CSDL được. Ghi sự kiện vào bảng Outbox trong cùng giao dịch, Worker xử lý sau và có thử lại. Được: công bố kết quả thật sự nguyên tử (QT10). Mất: thông báo đến trễ vài giây.

### ADR-09 · Phiên ghép đội chỉ có phòng 1-1 và Đội–ứng viên

- **Phương án:** nhóm ngẫu nhiên 3–4 người lạ · phòng 1-1 và Đội–ứng viên.
- **Chọn hai kiểu phòng.** Được: dễ hiểu với sinh viên, đội đang thiếu người có đường tuyển thêm, thuật toán đơn giản và dễ test. Mất: ít cơ hội gặp nhiều người cùng lúc; người lẻ phải chờ đợt sau.

### ADR-10 · Docker Compose tự chủ (Staging Ubuntu tự dựng → Production máy chủ ĐHĐN) + MinIO S3-compatible

- **Phương án:** Vercel + Supabase + dịch vụ quản lý riêng cho Realtime/Worker · đóng gói 100% bằng Docker Compose (kèm MinIO chuẩn S3).
- **Chọn Docker Compose tự chủ.** Staging chạy trên máy chủ Ubuntu 24.04 tự dựng của nhóm (4 nhân/8 luồng, 8 GB RAM, SSD, LAN, public qua Cloudflare Tunnel + SSH Tailscale — chi phí 0 đ); Production triển khai lên VM máy chủ ĐHĐN (≥ 4 vCPU / 8 GB RAM) chạy sau Reverse Proxy/SSL của ĐHĐN. Tệp dự thi dùng giao thức S3-compatible (MinIO nội bộ, đổi sang R2/S3 chỉ qua `S3_ENDPOINT`). Được: không phụ thuộc cloud bên thứ ba, chuyển từ Staging sang hạ tầng ĐHĐN nhanh, WebSocket ổn định, tiết kiệm chi phí. Mất: TV1 chủ động lo cấu hình máy chủ, sao lưu ngoài VM và phối hợp mở outbound/WebSocket với Trung tâm CNTT ĐHĐN.
- **Nguồn image MinIO (cập nhật ở #209, 2026-12-09):** MinIO đã ngừng phát hành image Docker bản cộng đồng; `minio/minio` trên Docker Hub và `quay.io/minio/minio` không còn kéo về được. `T-009` từng dùng image Chainguard `cgr.dev/chainguard/minio` ghim theo digest, nhưng từ 2026-12-09 registry trả 403 khi tải layer của cả digest đã ghim lẫn bản `latest`, nên `docker compose up` trên máy mới và job `compose-smoke` đều lỗi. Nay `docker/minio/Dockerfile` build `minio` và `mc` từ mã nguồn chính chủ (`github.com/minio/minio`, `github.com/minio/mc`, AGPLv3), ghim tag RELEASE cuối cùng kèm SHA commit, chạy bằng uid 65532 như image cũ để volume `minio-data` đã có vẫn dùng được. Được: không phụ thuộc nhà phát hành image bên thứ ba, image 206 MB (bản Chainguard 236 MB). Mất: lần build đầu lâu thêm khoảng 4 phút (sau đó dùng cache). **Rủi ro:** hai repo upstream đã lưu trữ (archived) nên không còn bản vá bảo mật; chấp nhận được cho máy cá nhân và CI, nhưng trước khi đưa Staging/Production lên (`T-048`) cần chọn lại: dùng R2/S3 thật, hoặc đổi sang kho S3-compatible còn được duy trì (RustFS, SeaweedFS). Ứng dụng không phải sửa vì chỉ dùng biến `S3_*`.

### ADR-11 · Bài nộp bằng đường dẫn ở MVP, tải tệp ở Milestone 3

- **Chọn:** MVP (Milestone 2) chỉ nhận đường dẫn đã qua kiểm tra SSRF; tải tệp (kèm quét mã độc) làm ở Milestone 3. Được: giảm khối lượng và rủi ro bảo mật cho bản đầu. Mất: đội phải tự để tài liệu ở chế độ công khai cho tới khi có tải tệp.

### ADR-12 · Phiên thử để demo và kiểm thử

- **Chọn:** BTC/Admin được mở phiên ghép đội bắt đầu ngay (`is_trial`), không tính vào thống kê. Được: demo 09/01 và E2E không phụ thuộc lịch 20:00. Mất: thêm một endpoint và một cờ cần lọc trong thống kê.

### ADR-13 · v1.0 triển khai Google OIDC trước, đẩy Microsoft 365 sang sau v1.0

- **Bối cảnh:** Đăng nhập Microsoft 365 cần đăng ký ứng dụng Entra ID và xác nhận mã tenant của từng trường thành viên; trong khung 6 tuần, ưu tiên hoàn thiện luồng nghiệp vụ lõi trước.
- **Chọn:** v1.0 chỉ bật Google OIDC (`Authorization Code + PKCE`, kiểm `email_verified` và tên miền) kèm đăng nhập giả lập cho dev/test; sinh viên các trường dùng Microsoft 365 tạm dùng tài khoản Google cá nhân và xác minh qua trường + MSSV (U02, B12, A01). CSDL (`email_domains.provider`, `tenant_id`, `users.auth_provider`) và đường dẫn `/auth/oidc/{provider}/*` giữ sẵn để cắm Microsoft 365 sau v1.0 mà không phải sửa schema. Được: giảm rủi ro cấu hình Azure/tenant ở tuần 1, tập trung vào lõi cuộc thi. Mất: sinh viên trường dùng Microsoft 365 chưa tự động có huy hiệu ngay ở v1.0.

### ADR-14 · Khóa chính và tham số URL dùng UUIDv7 thay cho BIGSERIAL

- **Bối cảnh:** Các đường dẫn tài nguyên (`/teams/[teamId]`, `/drop/rooms/[roomId]`, `/connections/[id]`, `/feed/[postId]`…) nếu dùng số tự tăng `BIGSERIAL` sẽ dễ lộ quy mô và thứ tự tạo bản ghi; trong khi mã hóa AES hai chiều ở tầng API làm tăng độ phức tạp mà không thay thế được kiểm tra phân quyền.
- **Phương án:** (a) Giữ `BIGSERIAL` · (b) `BIGSERIAL` + `Sqids` ở tầng API · (c) Dùng `UUID` chuẩn **UUIDv7** trực tiếp làm khóa chính (riêng `audit_logs` giữ `BIGSERIAL` cho chuỗi băm nội bộ; đường dẫn mời dùng token ngẫu nhiên ≥ 128-bit lưu hash SHA-256).
- **Chọn (c).** Được: không đoán được số lượng/ID kế tiếp trên URL, không cần tầng encode/decode, phần đầu theo thời gian nên giữ hiệu năng B-tree index PostgreSQL tốt hơn UUIDv4; vẫn bắt buộc kết hợp phân quyền 2 lớp trả `404 NOT_FOUND` để chống IDOR. Mất: mỗi khóa chiếm 16 byte thay vì 8 byte và URL dài hơn số nguyên.

### ADR-15 · Bổ sung xác minh email trường bằng mã OTP 6 số sau khi đăng nhập Google OIDC (cập nhật cơ chế v1.0 của ADR-13)

- **Bối cảnh:** Rà soát DNS MX thực tế các trường thành viên ĐHĐN cho thấy đa số (6–8/9 đơn vị như DUT, DUE, UTE, UED, UFLS, SMP, `sv.kontum.udn.vn`…) dùng Microsoft 365, chỉ ít đơn vị (như VKU) dùng Google Workspace cho sinh viên. Nếu ở v1.0 chỉ cấp `DOMAIN_VERIFIED` tự động qua Google OIDC như ADR-13, khoảng 80–90% sinh viên phải khai báo MSSV và chờ BTC/Admin duyệt tay ở B12/A01.
- **Phương án:** (a) Giữ nguyên ADR-13 (duyệt tay MSSV cho toàn bộ trường Microsoft 365) · (b) Triển khai ngay Microsoft 365 OIDC multi-tenant trong W1 · (c) Giữ đăng nhập Google OIDC duy nhất ở v1.0, bổ sung luồng xác minh nhanh email trường ĐHĐN bằng **mã OTP 6 số** (áp dụng cho cả tên miền Microsoft 365 lẫn Google Workspace), đồng thời giữ khai báo Trường + MSSV (U02) làm đường dự phòng.
- **Chọn (c).** Được: 100% sinh viên mọi trường ĐHĐN tự nhận huy hiệu `DOMAIN_VERIFIED` trong ~30 giây mà không cần xin đăng ký Entra ID/tenant của từng trường; dùng OTP 6 số lưu hash trên Redis (TTL 10 phút, sai tối đa 5 lần, giới hạn 60 giây/lần và 5 lần/giờ) tránh lỗi Microsoft Safe Links tự bấm trước magic link 1 chạm; ràng buộc `UNIQUE (LOWER(school_email))` trên `users` chống dùng 1 email trường xác minh nhiều tài khoản Gmail và không tự nâng `system_role` sang `STAFF`/`ADMIN`. Mất: thêm 2 endpoint (`API-133`, `API-134`) và phụ thuộc cấu hình SPF/DKIM/DMARC chuẩn (`T-044`) để email OTP không rơi vào thư mục Spam của Outlook ĐHĐN.

### ADR-16 · Tách vòng đời đề tài NCKH độc lập và chuyển tiếp Lab-to-Market tạo bản nháp giữ quyền tại nguồn

- **Bối cảnh:** Sinh viên ĐHĐN vừa tham gia cuộc thi đổi mới sáng tạo vừa làm đề tài NCKH liên trường; cần cầu nối hai chiều Lab-to-Market giữa đề tài NCKH và dự án thi nhưng không được làm vỡ quy trình cuộc thi lõi, không trộn quyền truy cập tệp/điểm/nhận xét giữa hai hồ sơ và vẫn giữ tương thích với các đội thi đã có.
- **Phương án:** (a) Mô hình hóa đề tài NCKH như một loại "cuộc thi đặc biệt" dùng chung bảng `teams`/`submissions` · (b) Tách 6 bảng `research_*` có máy trạng thái riêng (`DRAFT → AWAITING_ADVISOR → AWAITING_UNIT → ACTIVE → AWAITING_ACCEPTANCE → CLOSED`, với kết luận `research_acceptances.outcome IN ('PASS','FAIL')`), nối với đội thi qua `research_competition_links` có khóa duy nhất có điều kiện theo cặp nguồn–đích (`QT16`, `QT17`), chỉ sao chép tên và tóm tắt khi tạo bản nháp đích.
- **Chọn (b).** Được: vòng đời xét duyệt GVHD → Đơn vị chủ trì → Nghiệm thu (`QT13–QT15`) tách bạch hoàn toàn khỏi vòng thi/hội đồng chấm, không rò rỉ tệp hay điểm sang hồ sơ đích (`QT16`), chống tạo trùng khi gửi đồng thời (`QT17`), tương thích ngược 100% với bảng `teams` cũ (`project_summary NULL`). Mất: thêm 6 bảng CSDL, 18 endpoint (`API-135–149`, `API-155–157`), 6 màn hình UI (`SC-42–SC-47`) và 16 task (+54 giờ); các nghiệp vụ NCKH nâng cao (phản biện kín, hội đồng, kinh phí, xác nhận giờ NCKH) giữ rõ ở lộ trình sau demo `09/01/2027`.

### ADR-17 · Phân quyền chi tiết đề tài NCKH: chủ nhiệm, hiển thị theo lượt xử lý và vòng đời lời mời

- **Bối cảnh:** Khi chốt ma trận phân quyền `T-151`, đặc tả `R01`–`R08` và `QT13` chưa nói rõ 4 điểm: tài khoản `STAFF` có làm chủ nhiệm không; GVHD và cán bộ đơn vị có thấy bản nháp chưa gửi không; lời mời `PENDING` xử lý ra sao khi đề tài rời `DRAFT`; có mời lại người đã từ chối không.
- **Phương án:** (a) Giữ tối thiểu theo hợp đồng cũ: `STAFF` tạo được đề tài, người được chọn thấy hồ sơ ngay từ khi gán, lời mời `PENDING` treo và trả `409`, không mời lại · (b) Theo thông lệ của hệ thống xét duyệt và lời mời: chỉ sinh viên làm chủ nhiệm; người duyệt chỉ thấy hồ sơ khi tới lượt mình; lời mời hết hiệu lực khi gửi; cho mời lại sau thời gian chờ.
- **Chọn (b).** Được: tránh xung đột lợi ích khi giảng viên vừa làm chủ nhiệm vừa duyệt; bản nháp không lộ cho GVHD đã bị đổi trước khi gửi; người được mời biết rõ lời mời đã hết hiệu lực thay vì bị ẩn hoặc ghi sai là từ chối; người từng từ chối vẫn có thể tham gia nhưng có thời gian chờ chống làm phiền. Mất: thêm giá trị `EXPIRED` cho `research_members.status`, `API-139` ghi thêm sự kiện Outbox, `API-144`/`API-145` lọc theo lịch sử `research_decisions` (không thêm cột), thêm 1 tham số môi trường cho thời gian chờ mời lại.

### ADR-18 · Chốt thiết kế lưu trữ và phạm vi dữ liệu theo Request changes T-004 / PR #170

- **Bối cảnh:** Rà soát T-004 phát hiện các ghi chú chưa chốt và thiếu ánh xạ giữa thiết kế CSDL với API. Áp dụng Q1–Q7 và DB-1–DB-10 do Tech Lead quyết định tại PR #170; giữ nguyên ADR-01–ADR-17 và các hợp đồng ngoài phạm vi.
- **Chọn:** manifest bất biến trong `submission_versions.content` cho OFFICIAL/LINK_FIX, gồm `linksSnapshot[]` và `filesSnapshot[{fileId, objectKey, sha256, originalName}]`; không thêm bảng snapshot. API-38 chặn xóa tệp đã được các phiên bản này tham chiếu bằng `409 RESOURCE_IN_USE`. Rút đội trước nộp chính thức giải phóng thành viên đang hoạt động trong cùng transaction, giữ lịch sử. Kênh Bảng tin giữ predicate REQUESTED/OPEN/REVEALED và giới hạn 5 kênh OPEN/REVEALED còn hạn dưới khóa bài đăng. Slot cố vấn BOOKED/DONE vẫn chiếm chỗ; chỉ CANCELLED giải phóng, slot chung ghi vòng đang OPEN vào booking.
- **Lưu trữ và quyền:** giữ D15 và metadata phòng; tin nhắn dùng purge_after, không dọn khi báo cáo OPEN/AUTO_HIDDEN. Bằng chứng được ẩn danh hóa/xóa nội dung chậm nhất 180 ngày sau resolved_at của RESOLVED_VIOLATION/RESOLVED_DISMISSED. Audit payload chỉ giữ ID/trạng thái cần thiết, loại token/OTP và PII dư thừa trước khi ghi, không sửa lịch sử bất biến. Giữ ACTIVE/CLOSED và PASS/FAIL theo ADR-16; tên miền VKU/UED vẫn STUDENT, STAFF cần xác minh Admin hoặc lời mời định danh.
- **Ràng buộc khóa ngoại Phiên ghép đội (`T-034`, PR #208, chốt 2026-12-09 và 2026-12-10):**
  - FK của `drop_messages` tới `drop_rooms` và `drop_participants` đổi từ CASCADE sang **RESTRICT**. Nếu để CASCADE, chỉ cần xóa phòng hoặc xóa người tham gia là mất luôn tin chưa đến `purge_after` hoặc tin đang làm bằng chứng cho báo cáo OPEN/AUTO_HIDDEN, trái D15. Chỉ Worker dọn tin theo `purge_after`; metadata phòng được giữ lại.
  - `drop_participants` dùng **FK ghép** `(room_id, session_id)` trỏ tới `drop_rooms(id, session_id)`, dựa trên `UNIQUE (id, session_id)` của `drop_rooms`, thay cho FK đơn `room_id`. Nhờ vậy `session_id` của người tham gia luôn trùng phiên của phòng, và `UNIQUE (session_id, user_id)` thực sự bảo đảm mỗi người chỉ vào một phòng mỗi phiên, không thể né bằng cách khai `session_id` sai.
  - Được: CSDL tự chặn dữ liệu sai phạm vi. Mất: thêm một unique index trên `drop_rooms`, và khi xóa phòng còn tin, dịch vụ phải xử lý lỗi RESTRICT.
  - Các ràng buộc liên bảng còn lại vẫn để **dịch vụ kiểm trong transaction**, không thêm FK ghép, theo Tab 3:
    - registration cùng phiên và cùng người với participant;
    - đội của `drop_registrations`/`drop_rooms` thuộc cùng cuộc thi với phiên.

    Tiêu chí test của các ràng buộc này nằm ở `T-067` (đăng ký) và `T-068` (Worker ghép phòng).
- **Đồng bộ schema:** thêm push_subscriptions; alias_blocks dùng id UUIDv7 và UNIQUE cặp; đưa cấu hình mentoring và mốc công bố xuống rounds; thêm semester/summary, tóm tắt điều kiện/giải thưởng, liên hệ đơn vị, note báo cáo; reject_reason thành TEXT[] với 5 mã hợp lệ, là nguồn filterReasons[] của API-46/API-47/API-49 và WS-02 (WS-02 chỉ trả lý do của chính người nhận, không lộ lý do người khác). Giữ API-14 và Redis msg_idem. Tổng 57 bảng (50 PK UUID đơn, 1 BIGSERIAL, 6 PK ghép).
- **Hệ quả:** manifest giữ ổn định bản chấm nhưng JSONB không cung cấp FK cho fileId; dịch vụ phải kiểm cấu trúc/phạm vi và khóa bài nộp khi snapshot/xóa. Migration triển khai sau phải chuyển dữ liệu cũ và xử lý cột liên hệ NOT NULL, PK alias_blocks, lịch theo vòng; PR này chỉ cập nhật thiết kế, chưa triển khai hay kiểm thử migration/PostgreSQL.

### ADR-19 · Monorepo: gói nội bộ xuất mã nguồn TS và các phiên bản đã chốt

- **Bối cảnh:** `T-008` dựng monorepo cho 3 tiến trình (`apps/web`, `apps/realtime`, `apps/worker`) dùng chung `packages/core` và `packages/db`. Cả 5 thành viên cùng sửa các gói này hằng ngày nên vòng phản hồi khi dev phải ngắn, còn bản chạy thật phải đóng gói được bằng Docker (`T-009`).
- **Phương án:** (a) mỗi gói tự biên dịch ra `dist/` bằng `tsc` rồi app dùng `dist/` · (b) gói xuất thẳng `src/*.ts`, app tự biên dịch: Next dùng `transpilePackages`, Realtime/Worker chạy `tsx watch` khi dev và gộp gói nội bộ bằng `tsdown` khi build.
- **Chọn (b).** Được: sửa `core` thấy ngay ở cả 3 tiến trình mà không phải chạy watch cho từng gói, không có lỗi `dist/` cũ; Prisma 7 sinh client dạng TS nên hợp với cách này. Mất: Turbo không tự biết app phụ thuộc mã nguồn gói khác. Đã xử lý bằng task `transit`: sửa `core` sẽ làm mới cache `lint`, `typecheck`, `test`, `build` của mọi gói dùng nó.
- **Đóng gói khi chạy thật:** `tsdown` chỉ gộp gói nội bộ `@ud-nexus/*` vào `dist/index.mjs`. Thư viện ngoài (`socket.io`, sau này `bullmq`, `@prisma/client`…) vẫn nằm trong `node_modules`, vì Prisma cần engine/adapter riêng và Socket.IO có phụ thuộc tùy chọn không gộp tin cậy được. Vì vậy `dist/index.mjs` **không chạy riêng một mình**: image Docker (`T-009`) phải cài phụ thuộc production của từng app, ví dụ bằng `pnpm --filter @ud-nexus/realtime deploy --prod --legacy <thư mục>` (đã thử: thư mục ra chỉ có `dist/` và `socket.io`, chạy được) hoặc `turbo prune --docker`. Gói nội bộ chỉ nằm trong `devDependencies` của Realtime/Worker vì đã được gộp vào bản build. Web dùng bản build của Next như thường.
- **Phiên bản chốt (ghi chính xác trong `package.json`, không dùng `^`):**
  - Node 22 LTS (≥ 22.18, Prisma 7 yêu cầu).
  - pnpm 11, có cách ly bản phát hành mới. Không thêm ngoại lệ `minimumReleaseAgeExclude`: bản quá mới thì chờ qua thời gian cách ly. Chỉ `prisma`, `@prisma/engines`, `esbuild` được chạy script cài đặt (`allowBuilds`).
  - TypeScript 6.0. TypeScript 7 chưa dùng được với `typescript-eslint`, vốn yêu cầu bản dưới 6.1.
  - ESLint 9.39. ESLint 10 chưa được `eslint-plugin-react`, `eslint-plugin-import` và `jsx-a11y` (nằm trong `eslint-config-next`) hỗ trợ. ESLint 9 đã hết hỗ trợ chính thức (pnpm báo deprecated). Rủi ro thấp vì ESLint chỉ chạy lúc phát triển và trên CI, không đi vào bản chạy thật; nâng lên 10 khi `eslint-config-next` hỗ trợ.
  - Next 16.5, React 19.3, Tailwind 4, Socket.IO 4.8, Vitest 5.
  - Prisma 7.10 bản ổn định. npm đang gắn `latest` cho 8.0 RC.
- **Quy tắc lint bắt buộc:** kiểm tra theo kiểu (`no-floating-promises`, `no-misused-promises`), cấm `console.log`, biến môi trường phải khai báo trong `turbo.json`, quy tắc `jsx-a11y` ở mức lỗi (WCAG 2.2 AA trong Definition of Done).
- **Hệ quả:** khi nâng TypeScript lên 7 hoặc ESLint lên 10 phải chờ các plugin trên hỗ trợ và ghi lại vào ADR này. Biến môi trường mới phải thêm vào `turbo.json`, nếu không lint sẽ chặn.

### ADR-20 · Cách hiện thực schema Prisma: UUIDv7, CHECK và chỉ mục viết tay

- **Bối cảnh:** `T-011` tạo nhóm bảng tài khoản đầu tiên. Thiết kế ([Tab 3](../design/03-thiet-ke-csdl.md)) dùng khóa UUIDv7 (ADR-14), trạng thái `VARCHAR + CHECK` (D09) và chỉ mục `UNIQUE (LOWER(email))` có điều kiện. Prisma 7.10 không biểu diễn được CHECK và chỉ mục theo biểu thức. PostgreSQL 17 chưa có hàm `uuidv7()`.
- **Phương án sinh UUIDv7:** (a) `@default(uuid(7))`: Prisma Client sinh khóa · (b) tự viết hàm PL/pgSQL làm DEFAULT trong CSDL.
- **Chọn (a).** Được: không thêm mã SQL phải tự bảo trì, mọi lệnh ghi của ứng dụng đều đi qua Prisma. Mất: lệnh `INSERT` bằng SQL thô hoặc trigger phải tự truyền `id`. Khi lên PostgreSQL 18 có thể chuyển sang `DEFAULT uuidv7()` bằng một migration.
- **CHECK và chỉ mục theo biểu thức:** viết tay ở cuối `migration.sql`, ngay dưới phần Prisma sinh. Chỉ mục có điều kiện trên cột thường (`ux_users_student_code`, `idx_auth_sessions_user_active`) khai báo trong `schema.prisma` bằng preview feature `partialIndexes`. Thêm CHECK chữ thường cho email và tên miền để dữ liệu sai bị chặn ngay tại CSDL.
- **Kiểm chứng:** `pnpm --filter @ud-nexus/db test:integration` áp migration vào một schema tạm, chạy `prisma migrate diff --exit-code` để bảo đảm `schema.prisma` khớp CSDL (Prisma bỏ qua CHECK và chỉ mục biểu thức, không sinh lệnh xóa), rồi thử từng ràng buộc và kiểm tra khóa là UUIDv7.
- **Hệ quả:** migration sau phải giữ quy ước "phần sinh + phần viết tay". Đổi tên cột có CHECK phải sửa CHECK bằng tay. `prisma migrate diff` cần `DATABASE_URL`: thiếu biến này Prisma 7.10 thoát mã 0 mà không in gì.

### ADR-21 · Quy ước API: một khai báo Zod cho cả kiểm tra dữ liệu và OpenAPI, Swagger UI qua CDN có SRI

- **Bối cảnh:** `T-012` dựng quy ước chung cho mọi Route Handler theo [Tab 2 mục 2.1](../design/02-tai-lieu-api.md): kiểm dữ liệu vào bằng Zod, OpenAPI 3.1 tại `/api/v1/openapi.json`, Swagger UI tại `/api/docs`, lỗi thống nhất có `hint` và `correlationId`, phân trang. Năm thành viên sẽ cùng viết khoảng 167 endpoint nên tài liệu không được lệch với mã.
- **Sinh OpenAPI:** (a) viết tay YAML · (b) `@asteasolutions/zod-to-openapi` với registry riêng · (c) `zod-openapi` đọc `.meta()` có sẵn của Zod 4. **Chọn (c).** Mỗi endpoint khai báo một lần bằng `defineEndpoint` (`apps/web/lib/api/endpoint.ts`). `apiRoute` dùng khai báo này để kiểm params/query/body, còn `buildOpenApiDocument` dùng nó để sinh tài liệu. Mã lỗi khai trong `errors` tự gộp theo HTTP status và trỏ tới component `ErrorResponse`. Endpoint mới phải thêm vào `apiEndpoints` trong `apps/web/lib/api/endpoints.ts`.
- **Danh mục mã lỗi:** `packages/core/src/api/error-catalog.ts` chép thông điệp và gợi ý từ `docs/design/data/api.json` để Web, Realtime, Worker dùng chung mà không đọc thư mục `docs` lúc chạy. `errors.test.ts` so khớp từng mã với thiết kế nên hai nơi không lệch nhau. 27 mã thiết kế chưa ghi "Gợi ý" được bổ sung hint tại đây; nếu nhóm sửa hint thì sửa luôn trong thiết kế.
- **Bộ xử lý lỗi tập trung:** `ApiError` thành đúng mã HTTP; lỗi khác thành `500 INTERNAL_ERROR` chỉ kèm `correlationId`, chi tiết ghi `console.error` dạng JSON phía máy chủ (T-082 thay bằng logger chung). `X-Correlation-Id` của request chỉ được giữ khi dài 8–128 ký tự `A-Z a-z 0-9 . _ : -`, nếu không thì sinh UUID mới, để chống chèn log. Đường dẫn `/api` và `/api/*` chưa có handler trả `404 NOT_FOUND` cùng cấu trúc (route `app/api/[[...path]]`). Giới hạn còn lại: gọi sai method trên route đã có (vd. `POST /api/docs`) vẫn nhận `405` rỗng do Next tự trả. Danh mục lỗi chưa có mã cho trường hợp này, cần nhóm bổ sung thiết kế. Thông điệp Zod đặt tiếng Việt (`z.config(z.locales.vi())`) khi nạp `core`.
- **Swagger UI:** (a) gói `swagger-ui-dist` phục vụ từ máy chủ · (b) tải từ jsDelivr. **Chọn (b)** với phiên bản ghim (5.36.0), `integrity` SHA-384 (đã đối chiếu với tarball npm) và CSP riêng cho trang: script và style chỉ được tải từ thư mục `swagger-ui-dist@5.36.0/` trên jsDelivr (không mở cả origin), script khởi tạo cho phép theo mã băm, `connect-src 'self'`. Được: không thêm phụ thuộc chạy thật (`swagger-ui-dist` kéo theo `@scarf/scarf` có script cài đặt thu thập thống kê) và không phải cấu hình truy vết tệp cho bản `standalone`. Mất: trang tài liệu cần Internet; nâng phiên bản phải tính lại mã băm (hướng dẫn trong `apps/web/app/api/docs/route.ts`).
- **Phân trang:** ngoài quy ước của Tab 2, `page` có chặn trên `PAGE_MAX = 10 000` để `skip = (page - 1) * size` không vượt số nguyên an toàn và gây lỗi 500 ở Prisma.
- **Query và body:** tham số xuất hiện một lần giữ dạng chuỗi, lặp lại thành mảng; lọc nhiều giá trị dùng `queryArray(...)` của `core` (nhận cả `?tag=a` lẫn `?tag=a&tag=b`), không dùng `z.array(...)`. `page`/`size` ghi đè tài liệu thành `integer` có `minimum`/`maximum` vì lược đồ nhận cả chuỗi chữ số. Thân rỗng được đưa qua lược đồ, nên body tùy chọn hợp lệ khi không gửi thân và `requestBody.required` trong OpenAPI tính từ chính lược đồ. `buildOpenApiDocument` chặn tham số `{...}` trên path khác lược đồ `params` và `operationId` trùng.
- **Gợi ý lỗi:** hint viết hoa chữ đầu để giao diện hiển thị riêng (thiết kế viết chữ thường vì đứng sau "Gợi ý:"). Tên trường số trong `details` xuất hiện trong hint (vd. `retryAfterSeconds` của RATE_LIMITED) được thay bằng giá trị thật. Lỗi 5xx có chủ đích (`ApiError`, vd. SERVICE_NOT_READY) ghi log mức warn; lỗi không xử lý ghi mức error kèm `cause`.
- **Hệ quả:** `/api/docs` và `/api/v1/openapi.json` đang bật ở mọi môi trường. Tab 2 cho phép tắt ở production nếu không cần; quyết định khi rà soát bảo mật `T-112`. Cũng để `T-112`/`T-049`: giới hạn kích thước body JSON và kiểm `Content-Type`; Next tự trả `OPTIONS` (204 kèm `Allow`) cho mọi đường dẫn `/api/*`, cần xét khi chốt CORS. `defineEndpoint` hiện chỉ mô tả JSON; các API tải tệp hoặc multipart (API-18, API-37, API-38, API-41) sẽ mở rộng `contentType` khi làm. `core` giờ phụ thuộc `zod`, nên `tsdown` gộp `zod` vào `dist/index.mjs` của Realtime và Worker (khoảng 200 KB, vẫn chạy độc lập). Khi Realtime cần Zod cho payload Socket.IO, thêm `zod` vào `dependencies` của app để giữ đúng cách đóng gói của ADR-19.

### ADR-22 · Đăng nhập Google OIDC: openid-client, giao dịch OIDC trong cookie ký HMAC, phiên phía máy chủ

- **Bối cảnh:** `T-013` làm API-01, API-02, API-03 (G05, QT1, QT12). Cần PKCE, `state`, `nonce`, chỉ cấp huy hiệu khi `email_verified` và tên miền khớp `email_domains`, ghi `consent_records` khi người dùng chấp thuận. Phiên đầy đủ (API-04, gia hạn trượt, đăng xuất) là `T-015`; đăng nhập giả lập và ma trận lỗi OIDC là `T-014`.
- **Thư viện OIDC:** (a) Auth.js · (b) `openid-client` 6 · (c) tự viết. **Chọn (b)**, ghim 6.9.1. Được: discovery, PKCE S256, kiểm `iss`/`aud`/`nonce`/chữ ký ID Token do thư viện đã kiểm định làm; giữ được bảng `auth_sessions` và mã lỗi của thiết kế. Auth.js áp mô hình bảng và phiên riêng, khó khớp Tab 3. Mất: tự viết phần phiên và cookie (`apps/web/lib/auth/`).
- **Giữ `state`, `nonce`, `code_verifier` giữa API-01 và API-02:** (a) bảng tạm trong CSDL · (b) Redis · (c) cookie `ud_oidc` HttpOnly, SameSite=Lax, `Path=/api/v1/auth/oidc`, sống 10 phút. **Chọn (c)**, ký HMAC-SHA256. Khóa suy ra từ client secret của nhà cung cấp (`HMAC(clientSecret, "ud-nexus:oidc-transaction:v1")`) nên không thêm biến môi trường; đổi client secret chỉ làm hỏng các lần đăng nhập đang dở. Chữ ký chặn kẻ tấn công cài cookie tự dựng (qua subdomain anh em) để ép nạn nhân đăng nhập vào tài khoản của kẻ tấn công. Callback chỉ xóa cookie khi thành công hoặc khi Google trả `error`; mã code chỉ dùng được một lần ở Google nên phát lại không có tác dụng.
- **Phiên:** token ngẫu nhiên 32 byte trong cookie `ud_session` (HttpOnly, SameSite=Lax, Secure khi `WEB_ORIGIN` là HTTPS); CSDL chỉ lưu SHA-256. Mã CSRF = HMAC(token phiên, hằng) gửi qua header `X-CSRF-Token` cho mọi request ghi, CSDL lưu SHA-256 của mã này. Thời hạn tạm: Admin, STAFF 30 phút không hoạt động và tối đa 12 giờ; người dùng khác hạn trượt 7 ngày, trần 30 ngày. Con số 30 ngày là giả định, `T-015` chốt. Cookie `ud_session` đặt `Expires` theo trần tuyệt đối, không theo hạn trượt hay nhàn rỗi: gia hạn trượt chỉ dời mốc trong CSDL, nên cookie theo hạn trượt sẽ hết trước phiên; hạn trượt và nhàn rỗi do máy chủ kiểm ở mỗi request.
- **Quy tắc đăng nhập:** `email_verified = false` thì trả 400 `EMAIL_NOT_VERIFIED_BY_PROVIDER`, không tạo tài khoản. Tài khoản tìm theo (`GOOGLE`, `sub`), không theo email: email trùng với tài khoản Google khác trả 409 `CONFLICT`. Chỉ cấp `DOMAIN_VERIFIED` tự động khi `email_domains` có bản ghi đang bật khớp tên miền, trường đang bật **và** `provider = 'GOOGLE'` (tên miền `MICROSOFT` như `sv.dut.udn.vn` giữ `UNVERIFIED` để xác minh qua OTP email trường theo ADR-15). Chỉ nâng tài khoản đang `UNVERIFIED`, không tự đổi trường đã khai báo, không cấp khi email trường đã xác minh cho tài khoản khác, không bao giờ đổi `system_role`. Hai lần đăng nhập đầu cùng lúc thì lần sau gặp P2002 và thử lại một lần. Mọi tên miền đều đăng nhập được khi Google báo `email_verified = true` (cả Gmail cá nhân): tên miền chỉ quyết định có cấp huy hiệu trường hay không, người dùng ngoài trường đi đường OTP email trường hoặc khai báo MSSV (QT1, U02). Chặn tên miền ngay lúc đăng nhập sẽ khóa ngoài sinh viên dùng Gmail, trái QT1.
- **Chuyển hướng:** lần đầu hoặc chưa đồng ý điều khoản hiện hành (`CONSENT_POLICY_VERSION = "2026.12"`) về `/login?step=consent&returnTo=…`, trừ tài khoản `SUSPENDED` (phiên hạn chế gọi API-03 nhận 403, nên về thẳng `returnTo` và giao diện hiện trạng thái bị khóa); người dùng hủy ở Google về `/login?error=<mã>`. Hai đường dẫn này để giao diện `T-040` dùng. `returnTo` chỉ nhận đường dẫn nội bộ và được kiểm lại sau khi chuẩn hóa (`/.//evil` thành `//evil` bị chặn). Lỗi trong callback (`OIDC_STATE_MISMATCH`, `EMAIL_NOT_VERIFIED_BY_PROVIDER`, `CONFLICT`) hiện trả JSON theo bảng lỗi API-02; có chuyển thành `/login?error=<mã>` cho trình duyệt hay không còn chờ nhóm chốt cùng `T-040`.
- **Tên trường phiên bản điều khoản:** API dùng `termsVersion` ở cả yêu cầu và phản hồi của API-03 (khớp API-151); CSDL giữ tên cột `consent_records.policy_version`.
- **Hệ quả:** biến `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` phải đặt cả hai hoặc không đặt (thiếu thì API-01 trả 503 `SERVICE_NOT_READY`). `email_domains` chỉ được chứa tên miền của trường: Google đặt `email_verified = true` cho mọi tài khoản Workspace, nên một dòng như `gmail.com` sẽ cấp huy hiệu cho bất kỳ ai. Để lại: thu hồi phiên cũ khi đăng nhập lại và giới hạn số phiên (`T-015`); ghi `ip_address` sau khi chốt proxy tin cậy (`T-049`, `T-082`); kiểm thêm claim `hd` nếu nhóm muốn chặt hơn. Test tích hợp của Web dùng `createTestDatabase` (`@ud-nexus/db/testing`) để tạo schema tạm, chạy bằng `pnpm --filter @ud-nexus/web test:integration` và trong job CSDL của CI.

### ADR-23 · Khung BullMQ trên Worker: một hàng đợi hẹn giờ, jobId cố định, quét bù khi khởi động

- **Bối cảnh:** `T-031` dựng hàng đợi cho công bố kết quả hẹn giờ (`T-065`), phiên Drop (`T-068`), dọn dữ liệu (`T-086`). Tiêu chí: job hẹn giờ vẫn chạy sau khi Worker khởi động lại.
- **Hàng đợi:** một hàng đợi `scheduled` với tiền tố khóa `udn` (tách khỏi khóa Socket.IO và giới hạn tần suất trên cùng Redis). Job phân biệt bằng tên; mỗi loại khai báo `defineJob({ name, schema, handle })` trong `apps/worker/src/index.ts`. Dữ liệu sai lược đồ hoặc tên chưa đăng ký thì thất bại ngay (`UnrecoverableError`), lỗi khác thử lại 5 lần, giãn cách tăng dần từ 10 giây. Handler phải idempotent vì job có thể chạy lại.
- **Hẹn giờ:** `scheduleJob` dùng delayed job với `jobId` cố định theo đối tượng (vd. `publish-results-<roundId>`). Hẹn lại cùng `jobId` thì gỡ bản cũ (đang chờ, đã xong hoặc thất bại) rồi thêm bản mới. Job đang chạy, kể cả job bị Worker khóa đúng lúc đang gỡ, thì giữ nguyên và trả `RUNNING`. Gỡ rồi thêm không nguyên tử: hai nơi hẹn cùng lúc có thể giữ bản cũ, và tiến trình chết giữa chừng thì mất job tới lần quét bù sau. Vì vậy CSDL là nguồn sự thật. Nơi gọi ghi mốc mới vào CSDL trước, handler đọc lại mốc khi chạy: chưa tới giờ thì `context.postpone(mốc)` (dời chính job, không tính là lần thử; mốc đã qua thì chạy lại ngay, `Invalid Date` thì job thất bại luôn), đã xong thì bỏ qua. Job đang chờ mà trùng tên, dữ liệu và mốc giờ (lệch không quá 1 giây) thì giữ nguyên và trả `UNCHANGED`, nên quét bù sau một lần khởi động lại bình thường không gỡ rồi thêm lại hàng loạt job. `cancelJob` gỡ job theo `jobId` (BTC hủy hẹn công bố, phiên Drop bị hủy); trả `RUNNING` nếu job đang chạy, khi đó handler đọc trạng thái hủy trong CSDL rồi bỏ qua. Delayed job nằm trong Redis (AOF bật), nên Worker tắt rồi bật vẫn chạy đúng giờ, và job đến hạn lúc Worker tắt chạy ngay khi Worker lên. Test tích hợp trên Redis thật kiểm cả hai trường hợp, cùng trường hợp Worker mất kết nối mà không kịp đóng. Chưa có test khởi động lại chính Redis (độ bền AOF).
- **Quét bù:** `StartupSweep.run({ queue })` đọc CSDL rồi gọi `scheduleJob` cho việc mà Redis thiếu, vd. API ghi CSDL xong nhưng chết trước khi thêm job, hoặc Redis mất dữ liệu. Quét bù lỗi chỉ ghi log; Worker vẫn chạy job đã có. Danh sách hiện rỗng; `T-065`, `T-068` thêm quét bù của mình.
- **Dừng:** Worker đóng hàng đợi trước, chờ job đang chạy xong rồi mới đóng health server. Job chạy quá 8 giây (giới hạn trước SIGKILL của Docker) bị cắt; BullMQ coi là job treo và chạy lại.
- **Phụ thuộc:** `bullmq` 6, `ioredis` 6 (BullMQ nạp lúc chạy), `zod` nằm trong `dependencies` của Worker theo ADR-19. `msgpackr-extract` (bản native tùy chọn) đặt `false` trong `allowBuilds`, msgpackr dùng bản JS. Docker image đã thử: tạo khóa `udn:scheduled:*`, nhận SIGTERM thoát mã 0.
- **Hệ quả:** Web thêm job hẹn giờ (API-104 trả 202) cần dùng chung tên hàng đợi, tiền tố và `scheduleJob`. Khi làm `T-065`, chuyển `schedule.ts` và hằng số hàng đợi sang một gói dùng chung (core không được import BullMQ). CI chạy test tích hợp hàng đợi trong job `build-test` với Redis 8 để không phải sửa danh sách check bắt buộc. Còn để `T-082` (logger chung): Redis mất kết nối thì BullMQ thử lại mãi và mỗi lần ghi một dòng lỗi, `/health/live` vẫn 200; cần gộp log lặp và thêm kiểm tra sẵn sàng có ping Redis.

### ADR-25 · Design system trên Tailwind 4, component tự viết, kiểm tiếp cận bằng Playwright + axe

- **Bối cảnh:** `T-037` đưa `tokens.css` vào Tailwind và dựng component nền (nút, ô nhập, thẻ, huy hiệu trạng thái, bảng) để `T-038`, `T-039`, `T-040` và mọi màn hình sau dùng chung. Tiêu chí: vùng bấm ≥ 24×24 px, focus nhìn rõ, trang mẫu component, WCAG 2.2 AA (axe).
- **Ánh xạ token:** (a) chép giá trị vào `@theme` · (b) `@theme inline` · (c) `@theme inline reference`. **Chọn (c).** Token đặt tên đúng không gian `--color-*` của Tailwind, nên (b) sinh thêm `--color-primary: var(--color-primary)` (tự tham chiếu, chỉ chạy được nhờ thứ tự lớp CSS); (a) tạo hai nguồn giá trị. `apps/web/app/tokens.css` là bản sao y nguyên `docs/design/tokens.css`, có test so khớp và nằm trong `.prettierignore`.
- **Component:** (a) shadcn/ui hoặc Radix · (b) tự viết trên Tailwind. **Chọn (b)** cho 5 component nền: nhỏ, không thêm phụ thuộc, khớp đúng quy tắc §6 (disabled kèm lý do, loading giữ nhãn, lỗi nối `aria-describedby`). Hộp thoại khóa focus ở `T-038` có thể cân nhắc Radix khi cần.
- **Phông:** Be Vietnam Pro và JetBrains Mono qua `next/font/google` (tải lúc build, trình duyệt không gọi Google). Build cần mạng tới Google Fonts.
- **Kiểm thử:** cấu trúc và thuộc tính ARIA bằng Vitest + `renderToStaticMarkup` (chạy trong `pnpm test`). Trên trình duyệt: Playwright 1.65 + `@axe-core/playwright` 4.14 (thẻ WCAG 2.0/2.1/2.2 A, AA), vùng bấm, vòng focus, bố cục ở 375 px và 1280 px; `pnpm --filter @ud-nexus/web test:e2e` sau khi build. Máy có Chrome đặt `PW_CHROMIUM_CHANNEL=chrome`.
- **Vùng bấm:** tăng theo cách bấm, không theo bề rộng màn hình. Trên thiết bị cảm ứng (`pointer: coarse`, gồm cả máy tính bảng xoay ngang rộng hơn 768 px), mọi nút có vùng bấm ≥ 44×44 px. Với chuột, nút `md` cao 44 px và nút `sm` cao 32 px, vẫn trên mức 24×24 px. Lý do: ngón tay cần 44 px dù màn hình rộng hay hẹp, còn cửa sổ laptop thu hẹp thì vẫn bấm bằng chuột. E2E chạy ba khung: điện thoại 375 px cảm ứng, máy tính bảng 1024 px cảm ứng, desktop 1280 px dùng chuột. Thẻ có `href` dùng lớp phủ `::after`; nút, liên kết hay ô nhập bên trong thẻ được nâng lên trên lớp phủ nên vẫn bấm riêng được.
- **Hệ quả:** E2E chưa chạy trong CI (cần tải Chromium, thêm job). Việc đưa Playwright + axe vào CI thuộc `T-043`, task này kế thừa cấu hình Playwright của `T-037`. `T-120` chỉ phụ trách ma trận kiểm thử QT1–QT17. Nhãn tiếng Việt của huy hiệu ngoài `RECRUITING` do `T-037` đặt (`components/ui/status.ts`), chờ nhóm duyệt.

## Sổ rủi ro

Khả năng (K) và Ảnh hưởng (A) chấm từ 1 đến 3. Rà lại ở mỗi buổi review tuần.

| # | Rủi ro | K | A | Giảm thiểu | Người theo dõi |
|---|---|:-:|:-:|---|---|
| R1 | Phiên ghép đội không chịu được tải đỉnh | 2 | 3 | Khung Socket.IO ở tuần 1 (T-030), kiểm thử tải ở tuần 3 (T-087), tối ưu ở tuần 4 (T-124); có thể giới hạn số người mỗi phiên | TV1 |
| R2 | Không đủ người thật cho buổi diễn tập và demo | 2 | 2 | Phiên chạy khi ghép được 1 phòng; mời 20+ sinh viên diễn tập (T-135); dữ liệu mẫu demo (T-121) | TV5 |
| R3 | Tiến độ 6 tuần gấp, trùng dịp nghỉ Tết dương lịch | 3 | 3 | Giao 548/735 giờ sức chứa (đã gồm 54 giờ NCKH); task ≤ 4 giờ; AI hỗ trợ; thứ tự cắt phạm vi trong [04 · Phương pháp](04-phuong-phap.md#khi-bị-trễ) | TV1 |
| R4 | Danh sách tên miền sinh viên ĐHĐN chưa đủ hoặc email OTP xác minh rơi vào Spam của Microsoft 365 | 2 | 2 | Xác minh tên miền sinh viên cả 9 đơn vị (Google & Microsoft 365) ở T-005; dùng OTP 6 số tránh Safe Links pre-fetch + cấu hình SPF/DKIM/DMARC (`T-044`) và test gửi thực tế vào hộp thư `.udn.vn`; giữ luồng khai báo Trường + MSSV (U02, B12/A01) làm phương án dự phòng | TV3 |
| R5 | Code do AI sinh có lỗi khó thấy hoặc không ai hiểu | 2 | 3 | Người phụ trách phải giải thích được code khi review; test QT bắt buộc; review chéo theo cặp | TV1 |
| R6 | Lỗ hổng bảo mật (SSRF, lộ danh tính ẩn danh, IDOR) | 2 | 3 | Rà soát bảo mật T-112, PR bảo mật bắt buộc TV1 review, test cho mọi QT | TV1 |
| R7 | Vi phạm Luật Bảo vệ dữ liệu cá nhân | 1 | 3 | Màn hình chấp thuận, xuất/xóa dữ liệu (T-045, T-046), hạn lưu trữ 90 ngày, nhật ký kiểm toán | TV1 |
| R8 | Phụ thuộc chéo làm người này chờ người kia | 2 | 2 | Hợp đồng API đã chốt ở Tab 2, dữ liệu giả cho giao diện, đường găng được review trong ngày | TV1 |
| R9 | Một người vắng dài ngày | 2 | 3 | Review chéo theo cặp, tài liệu trong repo, người review dự phòng nhận lại việc | TV1 |
| R10 | Email lời mời vào Spam hoặc Google OAuth bị giới hạn 100 người dùng ở chế độ Testing | 2 | 3 | Cấu hình transactional email (Resend/SES/Postmark) kèm DNS SPF/DKIM/DMARC (`T-044`); chuyển OAuth Consent Screen sang Production trước khi mở thí điểm (`T-114`) | TV1 |
