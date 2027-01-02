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
- **Chọn (c).** Được: 100% sinh viên mọi trường ĐHĐN tự nhận huy hiệu `DOMAIN_VERIFIED` trong ~30 giây mà không cần xin đăng ký Entra ID/tenant của từng trường; dùng OTP 6 số lưu hash trên Redis (TTL 10 phút, sai tối đa 5 lần, giới hạn 60 giây/lần và 5 lần/giờ) tránh lỗi Microsoft Safe Links tự bấm trước magic link 1 chạm; ràng buộc `UNIQUE (LOWER(school_email))` trên `users` chống dùng 1 email trường xác minh nhiều tài khoản Gmail và không tự nâng `system_role` sang `STAFF`/`ADMIN` (phần `STAFF` được ADR-57 thay). Mất: thêm 2 endpoint (`API-133`, `API-134`) và phụ thuộc cấu hình SPF/DKIM/DMARC chuẩn (`T-044`) để email OTP không rơi vào thư mục Spam của Outlook ĐHĐN.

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
  - Node 24 LTS (≥ 24.11), nâng từ Node 22 ngày 02/01/2027 vì Node 22 hết hỗ trợ ngày 30/04/2027. Script sao lưu trên máy chủ vẫn chạy bằng Node của máy chủ.
  - pnpm 12 (cần Corepack 0.37 trở lên), có cách ly bản phát hành mới. Không thêm ngoại lệ `minimumReleaseAgeExclude`: bản quá mới thì chờ qua thời gian cách ly. Chỉ `prisma`, `@prisma/engines`, `esbuild` được chạy script cài đặt (`allowBuilds`).
  - TypeScript 6.0. TypeScript 7 chưa dùng được với `typescript-eslint`, vốn yêu cầu bản dưới 6.1.
  - ESLint 9.39. ESLint 10 chưa được `eslint-plugin-react`, `eslint-plugin-import` và `jsx-a11y` (nằm trong `eslint-config-next`) hỗ trợ. ESLint 9 đã hết hỗ trợ chính thức (pnpm báo deprecated). Rủi ro thấp vì ESLint chỉ chạy lúc phát triển và trên CI, không đi vào bản chạy thật; nâng lên 10 khi `eslint-config-next` hỗ trợ.
  - Next 16.5, React 19.3, Tailwind 4, Socket.IO 4.8, Vitest 5.
  - Prisma 7.10. Prisma 8 đã phát hành chính thức cho PostgreSQL (25/12/2026) nhưng bỏ `@prisma/client`, `prisma generate` và thư mục `prisma/migrations`, phải viết lại toàn bộ truy vấn nên cần task riêng. npm gắn `latest` cho 8.0, không chạy `pnpm update --latest`.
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
- **Phiên:** token ngẫu nhiên 32 byte trong cookie `ud_session` (HttpOnly, SameSite=Lax, Secure khi `WEB_ORIGIN` là HTTPS); CSDL chỉ lưu SHA-256. Mã CSRF = HMAC(token phiên, hằng) gửi qua header `X-CSRF-Token` cho mọi request ghi, CSDL lưu SHA-256 của mã này. Thời hạn tạm: Admin, STAFF 30 phút không hoạt động và tối đa 12 giờ; người dùng khác hạn trượt 7 ngày, trần 30 ngày. Con số 30 ngày được `T-015` chốt ở ADR-24. Cookie `ud_session` đặt `Expires` theo trần tuyệt đối, không theo hạn trượt hay nhàn rỗi: gia hạn trượt chỉ dời mốc trong CSDL, nên cookie theo hạn trượt sẽ hết trước phiên; hạn trượt và nhàn rỗi do máy chủ kiểm ở mỗi request.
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

### ADR-24 · Phiên phía máy chủ: gia hạn trượt ghi thưa, đăng xuất, khóa tài khoản thu hồi trong cùng transaction

- **Bối cảnh:** `T-015` làm API-04, API-05 và hoàn thiện D01 (U01, QT1): Admin, BTC, Giám khảo tự đăng xuất sau 30 phút không hoạt động; khóa tài khoản thu hồi mọi phiên ngay.
- **Nơi đặt chính sách:** thời hạn theo vai trò, trạng thái phiên, cách gia hạn và phạm vi phiên là hàm thuần trong `packages/core/src/auth/session-policy.ts`, để Realtime (`T-030`) kiểm phiên khi bắt tay Socket.IO bằng đúng cách tính của Web. Phần đọc, ghi `auth_sessions` ở `apps/web/lib/auth/session.ts`.
- **Gia hạn trượt:** mọi request đã đăng nhập đều tính là hoạt động. Hạn mới = lúc hoạt động + cửa sổ (30 phút với `ADMIN`, `STAFF`; 7 ngày với sinh viên), không vượt trần tuyệt đối (12 giờ; 30 ngày với sinh viên). (a) ghi `auth_sessions` ở mọi request · (b) chỉ ghi khi lần gia hạn trước đã quá 60 giây. **Chọn (b)**: bớt ghi CSDL, đổi lại hạn có thể sớm hơn tối đa 60 giây. Lệnh ghi có điều kiện `revoked_at IS NULL` và `last_seen_at` đang lưu cũ hơn lần gia hạn này: không hồi sinh phiên vừa bị thu hồi song song, và request đọc trước nhưng ghi sau không kéo lùi hạn mà request mới hơn đã gia hạn. Không ghi được thì đọc lại phiên: đã thu hồi thì trả 401, đã được gia hạn xa hơn thì dùng hạn đang lưu. Đúng mốc hết hạn là hết hạn.
- **Vai trò nào nhận mức chặt:** D01 nêu Admin, BTC, Giám khảo. Quyền BTC nằm ở `organizer_members` (quyết định số 10 trong `01-phan-tich-yeu-cau.md`), không ở `system_role`, và chủ nhiệm CLB thường là sinh viên. Nên phiên nhận mức 30 phút / 12 giờ khi `system_role` là `ADMIN`, `STAFF` **hoặc** người dùng còn ít nhất một `organizer_members` chưa thu hồi. Người vừa được thêm vào BTC hay nâng lên `STAFF`/`ADMIN` khi phiên mức sinh viên đang mở thì bị siết ở lần ghi gia hạn kế tiếp (chậm nhất 60 giây): nhàn rỗi 30 phút tính từ lúc đó, trần tuyệt đối lấy mốc sớm hơn giữa trần cũ và lúc đó + 12 giờ. Chỉ tra `organizer_members` khi sắp ghi gia hạn nên không thêm truy vấn ở mọi request. Bị gỡ vai trò thì phiên giữ mức chặt tới khi đăng nhập lại. Giám khảo, Cố vấn theo phạm vi do `T-029` thêm vào `isSensitiveSessionRole` khi có `judge_assignments`, `mentor_slots`.
- **Trần 30 ngày cho sinh viên:** D01 không nêu trần. Không có trần thì token bị lộ dùng được mãi nếu kẻ gian vẫn gọi API. Chọn 30 ngày: sinh viên hoạt động đều chỉ phải đăng nhập lại mỗi tháng.
- **Đăng xuất (API-05):** chỉ thu hồi phiên hiện tại (`revoked_reason = LOGOUT`), phiên ở thiết bị khác giữ nguyên. Cần `X-CSRF-Token` như mọi request ghi; phiên hạn chế `SUSPENDED_APPEAL_ONLY` cũng đăng xuất được. Phiên đã hết hạn hoặc đã thu hồi trả 401 nhưng vẫn kèm `Set-Cookie` xóa `ud_session`, để trình duyệt không giữ cookie chết tới trần tuyệt đối. Không thu hồi phiên cũ khi đăng nhập lại và chưa giới hạn số phiên: QT1 chỉ yêu cầu thu hồi khi khóa, và `revoked_reason` chưa có giá trị cho trường hợp "bị phiên mới thay".
- **Khóa tài khoản:** `lockAccount` (`apps/web/lib/auth/account-lock.ts`) đặt `account_status = SUSPENDED` và thu hồi mọi phiên đang mở (`ACCOUNT_LOCKED`) trong cùng transaction; phiên đã thu hồi trước đó giữ lý do cũ. Tài khoản đã ẩn danh hóa hoặc không tồn tại trả 404. API chế tài ACCOUNT_LOCK gọi hàm này. Realtime ngắt Socket.IO của phiên bị thu hồi khi kiểm lại định kỳ (ADR-25).
- **API-04:** trả thêm `idleTimeoutMinutes` (30 hoặc `null`) ngoài các trường của Tab 2 để giao diện báo trước khi tự đăng xuất. `roles` gồm `system` và `organizerUnits` (`organizer_members` chưa thu hồi); vai trò Giám khảo, Cố vấn theo phạm vi do `T-029` thêm khi có bảng. Hàm bảo vệ nhận cờ `allowSuspended` chỉ để API-04, API-05 (sau này API-71, API-72) mở cho phiên hạn chế; `T-029` tổng quát hóa.
- **Hệ quả:** phiên hết hạn vẫn nằm trong `auth_sessions` với `revoked_at` rỗng; tác vụ dọn dữ liệu (`T-086`) xóa theo `idx_auth_sessions_expires`. Đồng hồ máy chủ là nguồn sự thật, nên các tiến trình Web, Realtime cần đồng bộ NTP.

### ADR-25 · Realtime: Redis adapter, kiểm cookie phiên khi bắt tay và kiểm lại định kỳ

- **Bối cảnh:** `T-030` dựng khung Socket.IO cho Phiên ghép đội (`T-070`), kênh kết nối (`T-104`) và thông báo (`T-044`). Tiêu chí: hai tiến trình realtime chia sẻ phòng qua Redis; kết nối không có phiên hợp lệ bị từ chối.
- **Adapter:** `@socket.io/redis-adapter` 8 (pub/sub) trên `ioredis` 6, cùng Redis với BullMQ. Chọn bản pub/sub thay cho `redis-streams-adapter` vì chưa cần khôi phục trạng thái kết nối; sự kiện gửi lúc client đang mất kết nối sẽ mất, `T-071` (bảo lưu 60 giây) tự lưu trạng thái phòng trong Redis/CSDL. Mỗi người dùng tự vào phòng `user:<id>` khi nối, để Web/Worker gửi thông báo tới mọi tab.
- **Xác thực khi bắt tay:** đọc cookie `ud_session`, băm SHA-256 rồi tra `auth_sessions` bằng Prisma, xét hiệu lực bằng `sessionState` của `@ud-nexus/core` (cùng cách tính với Web, ADR-24). Từ chối khi thiếu cookie, phiên thu hồi hoặc hết hạn, tài khoản `SUSPENDED` (phiên hạn chế chỉ dùng để khiếu nại qua API) hoặc đã ẩn danh hóa; client nhận `connect_error` với `UNAUTHENTICATED`, lỗi CSDL thì `SERVICE_UNAVAILABLE`. Realtime chỉ đọc, không gia hạn phiên: hoạt động trên socket không tính là hoạt động D01, nên Admin/BTC chỉ ngồi trong phòng chat quá 30 phút mà không gọi API nào sẽ bị ngắt ở lần kiểm lại kế tiếp. Không cần CSRF cho WebSocket; thay vào đó `allowRequest` từ chối header `Origin` khác `WEB_ORIGIN` (chống Cross-Site WebSocket Hijacking). Thiếu `Origin` vẫn cho qua vì trình duyệt luôn gửi khi khác origin.
- **Phiên bị thu hồi khi socket đang mở:** (a) Web phát sự kiện qua Redis (`@socket.io/redis-emitter`) khi đăng xuất, khóa tài khoản · (b) mỗi tiến trình Realtime kiểm lại phiên của socket cục bộ mỗi 60 giây bằng một truy vấn `id IN (...)`. **Chọn (b)**: bắt được cả đăng xuất, khóa tài khoản lẫn hết hạn mà Web không phải thêm Redis client, và không lọt trường hợp Web chết giữa lúc ghi CSDL và lúc phát sự kiện. Mất: socket có thể sống thêm tối đa 60 giây sau khi phiên bị thu hồi, cùng độ trễ với gia hạn phiên ở ADR-24. Khi cần ngắt ngay (chế tài trong phòng thảo luận), task đó thêm (a).
- **Phụ thuộc:** `@socket.io/redis-adapter`, `ioredis`, `@prisma/client`, `@prisma/adapter-pg` nằm trong `dependencies` của Realtime theo ADR-19 (Prisma Client sinh ra được gộp vào `dist/` cùng `@ud-nexus/db`). `readRedisUrl` chuyển từ Worker sang `@ud-nexus/core` để hai tiến trình dùng chung. Docker image đã thử khởi động và nhận SIGTERM.
- **Hệ quả:** CI chạy test tích hợp Realtime trong job `db-migrate` (thêm service Redis) vì cần cả PostgreSQL. Test dựng hai máy chủ Socket.IO trong một tiến trình test, mỗi máy chủ một cặp kết nối Redis riêng, nên chỉ có Redis mới đưa được sự kiện từ máy chủ này sang máy chủ kia.

### ADR-26 · Playwright + axe trên production standalone trong check build-test

- **Bối cảnh:** `T-043` cần E2E mẫu và kiểm tra tiếp cận chạy trong CI. Cấu hình duy nhất tại `apps/web/playwright.config.ts`, spec và helper axe tại `apps/web/e2e/`; root chuyển lệnh tới Web với `--fail-if-no-match`.
- **Trình duyệt:** chọn Chromium do Playwright quản lý, ghim `@playwright/test` 1.66.1 và `@axe-core/playwright` 4.14.1. Chạy hai project `chromium-mobile` (375×812, touch/mobile) và `chromium-desktop` (1280×800). Được: thời gian CI gọn, môi trường lặp lại được; mất: chưa có coverage Firefox/WebKit hay thiết bị thật.
- **Web server/build:** local build qua Turbo để sinh Prisma Client và kiểm tra đúng mã hiện tại; Web không cache build standalone trên Windows theo T-009. CI dùng build đã tạo trong job, không build lại. Chọn standalone `server.js` thay `next dev` hoặc `next start`; launcher E2E chép static/public vào output, không đổi cấu hình triển khai. Bind loopback, cổng mặc định 3100 có kiểm tra hợp lệ, `reuseExistingServer: false` để tránh test nhầm server.
- **CI:** thêm cài Chromium, E2E và upload báo cáo vào `build-test` đã là required check; giữ job/check hiện có, không tạo workflow trùng. CI dùng 2 workers, tối đa 1 retry, cấm `test.only`; lỗi cuối cùng làm job fail. HTML report, axe JSON và ảnh/trace khi lỗi nằm trong artifacts, giữ 7 ngày; không lưu thông tin xác thực.
- **Tiếp cận:** smoke kiểm tra HTTP/nội dung và không tràn ngang. Axe dùng các thẻ WCAG A/AA hỗ trợ (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`), có fixture cố ý sai chứng minh phát hiện lỗi. Axe xanh **không chứng minh toàn bộ WCAG 2.2 AA**; bàn phím, focus, trình đọc màn hình vẫn cần kiểm tay (T-128).
- **Phạm vi và phối hợp:** E2E hiện tại không cần dịch vụ dữ liệu. E2E nghiệp vụ sau dùng DB/Redis thử nghiệm độc lập và đăng nhập giả lập (T-014), không dùng OAuth thật/staging/production. ADR-27 của T-037 quy định về design system. T-043 được merge trước T-037 (#207); T-037 dùng chung cấu hình và helper axe này, chỉ thêm project `chromium-tablet-touch`. Quyết định CI tại đây cập nhật hướng tích hợp E2E của T-037, không thay quyết định component/token của ADR-27.

### ADR-27 · Design system trên Tailwind 4, component tự viết, kiểm tiếp cận bằng Playwright + axe

- **Bối cảnh:** `T-037` đưa `tokens.css` vào Tailwind và dựng component nền (nút, ô nhập, thẻ, huy hiệu trạng thái, bảng) để `T-038`, `T-039`, `T-040` và mọi màn hình sau dùng chung. Tiêu chí: vùng bấm ≥ 24×24 px, focus nhìn rõ, trang mẫu component, WCAG 2.2 AA (axe).
- **Ánh xạ token:** (a) chép giá trị vào `@theme` · (b) `@theme inline` · (c) `@theme inline reference`. **Chọn (c).** Token đặt tên đúng không gian `--color-*` của Tailwind, nên (b) sinh thêm `--color-primary: var(--color-primary)` (tự tham chiếu, chỉ chạy được nhờ thứ tự lớp CSS); (a) tạo hai nguồn giá trị. `apps/web/app/tokens.css` là bản sao y nguyên `docs/design/tokens.css`, có test so khớp và nằm trong `.prettierignore`.
- **Component:** (a) shadcn/ui hoặc Radix · (b) tự viết trên Tailwind. **Chọn (b)** cho 5 component nền: nhỏ, không thêm phụ thuộc, khớp đúng quy tắc §6 (disabled kèm lý do, loading giữ nhãn, lỗi nối `aria-describedby`). Hộp thoại khóa focus ở `T-038` có thể cân nhắc Radix khi cần.
- **Phông:** Be Vietnam Pro và JetBrains Mono qua `next/font/google` (tải lúc build, trình duyệt không gọi Google). Build cần mạng tới Google Fonts.
- **Kiểm thử:** cấu trúc và thuộc tính ARIA bằng Vitest + `renderToStaticMarkup` (chạy trong `pnpm test`). Trên trình duyệt: Playwright 1.65 + `@axe-core/playwright` 4.14 (thẻ WCAG 2.0/2.1/2.2 A, AA), vùng bấm, vòng focus, bố cục (`e2e/design-system.spec.ts`), dùng chung cấu hình Playwright và helper `e2e/axe.ts` của ADR-26; chạy bằng `pnpm test:e2e`.
- **Vùng bấm:** tăng theo cách bấm, không theo bề rộng màn hình. Trên thiết bị cảm ứng (`pointer: coarse`, gồm cả máy tính bảng xoay ngang rộng hơn 768 px), mọi nút có vùng bấm ≥ 44×44 px. Với chuột, nút `md` cao 44 px và nút `sm` cao 32 px, vẫn trên mức 24×24 px. Lý do: ngón tay cần 44 px dù màn hình rộng hay hẹp, còn cửa sổ laptop thu hẹp thì vẫn bấm bằng chuột. E2E chạy ba khung: điện thoại 375 px cảm ứng, máy tính bảng 1024 px cảm ứng, desktop 1280 px dùng chuột. Thẻ có `href` dùng lớp phủ `::after`; nút, liên kết hay ô nhập bên trong thẻ được nâng lên trên lớp phủ nên vẫn bấm riêng được.
- **Hệ quả:** E2E của trang mẫu chạy trong check `build-test` theo ADR-26 (`T-043`). `T-037` chỉ thêm project `chromium-tablet-touch` (1024×768, cảm ứng) vào cấu hình chung, nên smoke và axe của `T-043` cũng chạy ở khung này. `T-120` chỉ phụ trách ma trận kiểm thử QT1–QT17. Nhãn tiếng Việt của huy hiệu ngoài `RECRUITING` do `T-037` đặt (`components/ui/status.ts`), chờ nhóm duyệt.

### ADR-28 · Header bảo mật trong next.config, giới hạn tần suất cửa sổ trượt trên Redis, IP thật theo nguồn proxy khai báo

- **Bối cảnh:** `T-049` cần CSP, HSTS, nosniff, Referrer-Policy, frame-ancestors trên mọi phản hồi, và một bộ giới hạn tần suất dùng chung theo bảng "Giới hạn tần suất" của Tab 2 (đăng nhập 10/phút/IP trước, các ngưỡng khác gắn khi làm endpoint tương ứng).
- **Nơi gắn header:** (a) `headers()` trong `next.config.ts` · (b) `proxy.ts` sinh nonce mỗi request. **Chọn (a).** Áp cho cả trang, Route Handler, tệp tĩnh và trang 404 mà không phải chạy mã mỗi request. Mất: CSP của trang phải có `script-src 'unsafe-inline'` cho script hydrate nội tuyến của Next; dùng nonce thì mọi trang phải render động. Khi `T-112` rà OWASP mà cần chặt hơn thì chuyển sang (b). Route `/api/*` nhận CSP `default-src 'none'`; `/api/docs` bị loại khỏi mẫu này và giữ CSP riêng của ADR-21. Header cùng tên đặt trong `next.config` ghi đè header Route Handler tự đặt: `/api/docs` vẫn đặt `Referrer-Policy: no-referrer` nhưng nhận `strict-origin-when-cross-origin` (chỉ gửi origin khi tải từ jsDelivr). Muốn header riêng cho một đường dẫn thì loại đường dẫn đó khỏi mẫu trong `lib/security/headers.ts`, như đã làm với CSP. HSTS 2 năm, `includeSubDomains`, không `preload`. `connect-src 'self'`: client Socket.IO ở origin khác (vd. cổng 4001 khi chạy cục bộ) phải thêm origin vào CSP.
- **Bộ đếm:** (a) cửa sổ cố định `INCR` + `EXPIRE` · (b) cửa sổ trượt bằng sorted set trong một script Lua. **Chọn (b)** theo thiết kế ("Redis sliding window"): không cho dồn gấp đôi ngưỡng ở ranh giới hai cửa sổ. Script lấy giờ từ `TIME` của Redis để nhiều tiến trình Web đếm cùng một mốc. Lần bị từ chối không được ghi, nên chờ đủ `Retry-After` là thử lại được. Khóa `rate_limit:<quy tắc>:ip:<IP>`, hết hạn bằng cửa sổ. Ngưỡng nằm trong `RATE_LIMIT_RULES` (`packages/core`); Route Handler bọc handler bằng `withIpRateLimit(quy tắc, handler, deps)`.
- **Redis lỗi:** (a) chặn (trả 5xx) · (b) cho qua và ghi log mức error. **Chọn (b):** mất Redis không được khóa cả đăng nhập; log không chứa IP.
- **IP thật:** Route Handler không thấy địa chỉ socket, chỉ thấy header. `CLIENT_IP_SOURCE`: `direct` (mặc định, chạy cục bộ: hop cuối X-Forwarded-For, do Next tự đặt bằng địa chỉ socket khi request chưa có), `cloudflare` (staging: `CF-Connecting-IP`), `forwarded` (sau OpenResty của ĐHĐN: đi từ cuối X-Forwarded-For, bỏ hop thuộc `TRUSTED_PROXY_IPS`, dừng ở hop sai định dạng). Không đọc được IP thì đếm chung vào nhóm `unknown`. Ở `direct`, client tự gửi X-Forwarded-For thì Next giữ nguyên nên giả được IP; vì vậy `direct` chỉ được nhận khi `WEB_ORIGIN` là localhost (cùng điều kiện với đăng nhập giả lập), WEB_ORIGIN công khai mà để `direct` thì báo lỗi cấu hình.
- **Hệ quả:** staging đặt `CLIENT_IP_SOURCE=cloudflare` trong `docker-compose.staging.yml`; bản triển khai ĐHĐN phải đặt `forwarded` cùng IP của proxy. Đăng nhập giả lập (`/api/v1/auth/dev-login`) không bị giới hạn để E2E đăng nhập nhiều lần. Test tích hợp của bộ đếm chạy trên Redis thật trong job CSDL của CI.

### ADR-29 · Schema Prisma chia tệp theo miền, quan hệ ngược gom theo đoạn

- **Bối cảnh:** PR thêm bảng nào cũng xung đột ở `schema.prisma` (gần nhất #212). Prisma bắt khai quan hệ ở cả hai đầu, nên bảng có khóa ngoại tới `users`, `teams`, `competitions` phải thêm dòng vào `User`, `Team`, `Competition`. `prisma format` căn cột theo tên trường dài nhất của cả nhóm dòng liền nhau, nên một tên dài làm mọi dòng cũ đổi theo. Các PR lại cùng thêm vào cuối khối quan hệ và cuối tệp. Còn 34 bảng chưa làm, 33 bảng có khóa ngoại tới ba bảng trên.
- **Cách làm:** (a) giữ một tệp, gỡ xung đột bằng tay · (b) merge driver `union` trong `.gitattributes` · (c) chia thư mục `prisma/schema/` theo miền và gom quan hệ ngược thành đoạn theo miền. **Chọn (c)** (`T-242`). (b) bị loại vì GitHub không dùng merge driver tự khai khi kiểm tra và merge PR.
- **Quy ước:** `base.prisma` giữ generator và datasource; mỗi miền một tệp (`account`, `competition`, `drop`...). Trong model nhận quan hệ ngược từ miền khác, mỗi miền một đoạn ngăn bằng dòng trống, mở đầu bằng `// <Miền> (T-xxx)`. `prisma format` căn cột riêng từng đoạn (đã thử trên Prisma 7.10.1), nên thêm đoạn mới không đổi dòng của đoạn khác.
- **Hệ quả:** hai PR thêm đoạn vào cùng một model vẫn có thể xung đột ở chỗ tiếp giáp, nhưng chỉ cần giữ cả hai đoạn. `prisma.config.ts`, test drift và job `db-migrate` trỏ tới `prisma/schema`. Không đổi CSDL: `prisma migrate diff` từ tệp cũ sang thư mục mới không ra thay đổi. Mục "Kiểm chứng" của ADR-14 nay áp dụng cho cả thư mục.

### ADR-30 · Phòng thảo luận: một nơi dựng dữ liệu, online trên Redis, giai đoạn theo giờ máy chủ

- **Bối cảnh:** API-50 (Web) và WS-01, WS-02 (Realtime) trả cùng một trạng thái phòng, hai app không import lẫn nhau, và QT5 cấm lộ danh tính. Chỉ Realtime biết ai đang online. CSDL giữ `status = DISCUSSING` cho tới khi T-071, T-098 chuyển.
- **Cách làm (`T-070`):** (a) truy vấn đọc ở `packages/db`, payload dựng ở `packages/core` bằng cách chọn từng trường cho phép, hai app dùng chung; không chép bản ghi CSDL ra ngoài, không đọc họ tên, email, trường hay `user_id` của người khác. (b) Online là khóa Redis `drop:presence:<participantId>` sống 25 giây, Realtime gia hạn mỗi 10 giây, Web chỉ đọc; không thêm cột CSDL, Web không gọi HTTP sang Realtime. (c) Giai đoạn tính từ `discussion_ends_at`, `choice_ends_at` và giờ máy chủ, không chờ tiến trình nền đổi `status`; đúng mốc kết thúc là đã sang giai đoạn sau. (d) Socket vào kênh phòng trước khi đọc lịch sử, client khử trùng theo `messageId`. (e) Chống gửi trùng (`clientMsgId`, 24 giờ) và giới hạn 1 tin/giây đặt trên Redis, dùng được với nhiều instance. Redis giữ `messageId` (UUIDv7) cấp trước khi lưu, không phải cờ "đã lưu" ghi sau đó: gửi lại dùng đúng id ấy và khóa chính chặn bản trùng, kể cả khi Redis hoặc tiến trình lỗi giữa chừng. Bị loại: thêm cột `client_msg_id` vào `drop_messages` (phải đổi CSDL).
- **Hệ quả:** Redis lỗi thì API-50 vẫn trả dữ liệu nhưng mọi người hiện offline, còn gửi tin báo lỗi. Đóng tiến trình Realtime phải chờ việc đang chạy xong rồi mới đóng Redis (`RealtimeServer.close()`). T-071 khi đánh `left_at` phải gỡ socket của người đó khỏi kênh phòng. Realtime nghe Redis Pub/Sub `user:suspended` (WS-01, thân `{userId}`, hằng và hàm đọc trong `@ud-nexus/core`) và ngắt ngay socket của người bị khóa ở mọi instance, mỗi instance ngắt socket cục bộ của nó; instance chưa đăng ký được kênh thì `/health/ready` trả 503 (`userSuspended: fail`) và đăng ký lại ở mỗi lượt kiểm. API chế tài ACCOUNT_LOCK phải phát tin này sau khi transaction khóa tài khoản commit. Lượt kiểm lại định kỳ (ADR-25) vẫn là lưới an toàn khi tin không tới (Redis lỗi, Web chết giữa lúc commit và lúc phát).

### ADR-31 · Vòng đời phòng thảo luận: Realtime quét, CSDL phân xử

- **Bối cảnh:** T-071 cần hai bộ hẹn giờ cho mỗi phòng (giữ chỗ 60 giây, im lặng 90 giây), chạy đúng khi có nhiều instance Realtime và khi một instance chết.
- **Cách làm (`T-071`):** (a) `setTimeout` theo phòng trong bộ nhớ · (b) job BullMQ ở Worker rồi báo sang Realtime · (c) mỗi instance Realtime quét CSDL mỗi giây. **Chọn (c)**: mốc giờ nằm ở `disconnected_at` và `drop_messages.created_at` nên khởi động lại không mất; mọi lệnh ghi có điều kiện nên nhiều instance cùng quét thì chỉ một bên thắng và phát sự kiện. Mất: thêm hai truy vấn mỗi giây mỗi instance, và hai mốc trễ tối đa khoảng 1 giây. (a) mất hẹn giờ khi tiến trình chết; (b) thêm một đường báo chéo tiến trình cho mỗi tin nhắn.
- **Instance chết:** không có sự kiện `disconnect`, nên Redis giữ thêm khóa `drop:joined:<participantId>` (15 phút). Người có khóa này mà mất cờ trực tuyến thì bắt đầu được giữ chỗ từ lúc phát hiện. Người chưa vào phòng lần nào thì không bị tính là rời phòng: đặc tả chỉ nói tới người mất kết nối.
- **Hệ quả:** giữ chỗ và gợi mở chỉ chạy trong 8 phút thảo luận; sang giai đoạn chọn thì ai chưa chọn tính là `END` (QT5, T-098). Phòng `ENDED_EARLY` để `outcome` NULL. Tin hệ thống nhận diện bằng `kind = 'SYSTEM_PROMPT'` và `participant_id` NULL, không thêm cột `sender_type` (Tab 3). Sự kiện phát sau khi ghi CSDL: instance chết đúng giữa hai bước thì client thấy trạng thái mới khi vào lại phòng hoặc gọi API-50.

### ADR-32 · Kiểm tra và chốt bài nộp chính thức (T-058)

- DNS và HTTPS có thể mất vài giây trong khi thành viên đang tự lưu, khôi phục hoặc nộp lại. Phiên bản được chấm cần giữ nội dung, liên kết và tệp tại thời điểm nộp.
- Máy chủ kiểm tra liên kết ngoài transaction PostgreSQL, sau đó so lại phiên bản nháp, phiên bản nộp trước và các liên kết dưới khóa dùng chung với API-29/API-33. API-35 kiểm lại vai trò, quy mô, trạng thái vòng, hạn theo giờ máy chủ và tệp trước khi ghi bản `OFFICIAL` cùng con trỏ chính thức trong một transaction. Khi đã có bản nháp, giữ con trỏ bản nháp để autosave tiếp tục dùng cùng `baseVersion`. Nếu bản chính thức là phiên bản đầu tiên, khởi tạo cả hai con trỏ. U08 ở giai đoạn thí điểm yêu cầu tài liệu qua liên kết. Khi có tệp từ N09, tệp đính kèm phải đã quét sạch. Mốc bằng hạn chót vẫn hợp lệ theo cách so sánh của luồng lưu nháp.
- API-34 trả `checkedVersion`. API-35 nhận lại số này qua `X-Submission-Version` và kiểm tra dưới khóa để Trưởng nhóm chỉ nộp bản đã xác nhận. Nếu bản nháp đã đổi, API trả `409 CONFLICT` và giữ bản chính thức trước.
- Redis giữ khóa đang xử lý trong 60 giây để phục hồi sau gián đoạn. Giao dịch chỉ được chốt khi đổi thành công chính khóa của yêu cầu thành biên nhận 24 giờ. Biên nhận trỏ tới bản `OFFICIAL` bất biến. Khi đọc lại, PostgreSQL xác nhận phiên bản đã commit trước khi trả kết quả. Nếu giao dịch rollback sau lúc ghi biên nhận, yêu cầu tiếp theo có thể dùng lại khóa. Yêu cầu đang xử lý cùng khóa trả `409 CONFLICT`.

### ADR-33 · Audit log bất biến: hash chain tuần tự, kiểm tra theo batch và role runtime riêng

- **Bối cảnh (`T-028`):** `audit_logs` phải chỉ ghi thêm, giữ liên kết SHA-256 giữa các dòng và hỗ trợ kiểm tra toàn vẹn theo khoảng thời gian mà không tải toàn bộ lịch sử vào bộ nhớ.
- **Cách làm:** mọi writer dùng `appendAuditLog` bên trong cùng transaction nghiệp vụ ở PostgreSQL `READ COMMITTED`; advisory transaction lock được lấy trước khi đọc đuôi và cấp id, nên thứ tự id theo thứ tự commit. Canonical JSON sắp xếp khóa, chuẩn hóa UUID chữ thường, timestamp millisecond UTC, IP qua `inet::text`; hash bao phủ mọi cột nghiệp vụ. Trigger chặn UPDATE/DELETE/TRUNCATE. Verifier duyệt keyset batch và tìm hash của dòng trước theo id trước khi lọc range.
- **Ranh giới tin cậy:** trigger không ngăn owner/superuser vô hiệu hóa trigger hoặc viết lại chuỗi. Migration thu hồi quyền `PUBLIC`; deploy phải provision role runtime riêng không sở hữu bảng, không có quyền đặc biệt/kế thừa nguy hiểm, rồi chạy `packages/db/scripts/audit-runtime-grants.sql`. Môi trường Compose hiện dùng chung `POSTGRES_USER` nên chưa đạt ranh giới này.
- **Tương thích và giới hạn:** helper giữ adapter `appendOrganizerMemberAudit` cho T-025. `X-Correlation-Id` chỉ lưu vào cột UUID khi đúng định dạng, trường hợp khác thành `NULL`. Verify range xác nhận các dòng được chọn và predecessor trực tiếp, không phát hiện xóa phần đuôi; cần checkpoint ngoài nếu cần bằng chứng chống xóa đuôi. Query Admin trả IP và before/after payload đã tối thiểu hóa; việc ẩn IP khỏi API cần quyết định sản phẩm riêng.

### ADR-34 · Đổi thành viên và Trưởng nhóm trong cửa sổ nộp bài (T-053)

- API-26 và API-27 dùng vòng hiện tại như API-22. Cho phép khi cuộc thi `PUBLISHED`, vòng hiện tại `OPEN` hoặc vòng đầu còn `UPCOMING`, và giờ máy chủ chưa quá `submissionDeadline`. Hạn đăng ký điều khiển lập/gia nhập đội. Một bản chính thức đã gửi vẫn giữ nguyên manifest, con trỏ và người nộp khi đội thay đổi trước hạn.
- Hai API dùng cùng advisory lock đội với T-022. API-26 khóa tiếp các hồ sơ theo ID để kiểm quyền của autosave và thao tác khóa trường tuần tự với việc loại/rời đội. API-167 lấy khóa đội trước khi kiểm quyền và tạo hồ sơ. API-35 dùng thứ tự đội, rồi hồ sơ và kiểm lại vai trò Trưởng nhóm trong giao dịch. Khóa trường Redis đã cấp tự hết theo QT7.
- Tự rời ghi `leftAt` và giữ `removedById = NULL`. Khi Trưởng nhóm loại người khác, `removedById` lưu ID người thực hiện. QT3 dùng trường đã chụp lúc gia nhập. API-27 khóa cả hai tài khoản theo thứ tự ID bằng khóa dùng chung với thao tác đình chỉ, rồi kiểm tra trạng thái của họ trước khi cập nhật. Giao dịch giữ Trưởng nhóm cũ nếu tài khoản người nhận đã bị đình chỉ hoặc ẩn danh hóa. Khi chuyển giao hợp lệ, giao dịch hạ vai trò cũ trước khi nâng vai trò mới để giữ ràng buộc một Trưởng nhóm.

### Quyết định T-025 · Hồ sơ đơn vị và lời mời thành viên BTC

Theo [quyết định ngày 17/12/2026 ở issue #25](https://github.com/cat1454/UD_NEXUS/issues/25#issuecomment-7797573459):

- API-81 và API-166 trong T-025 chỉ xử lý `ORGANIZER_MEMBER`. T-061 (#61) mở rộng cho `JUDGE`, T-092 (#92) cho `MENTOR` trên cùng hợp đồng. T-025 không phụ thuộc hai task này.
- API-77 bắt buộc minh chứng, là URL HTTP(S) hoặc tệp tải lên (PDF, ảnh tối đa 10 MiB); API-78 giữ nguyên hoặc thay bằng minh chứng khác, không nhận `null` để xóa. Tệp chỉ thành viên đơn vị, Chủ trì cấp trên trực tiếp và Quản trị ĐHĐN mở được (API-225).
- Khi đơn vị `NEEDS_INFO`, `LEAD` và `COLLABORATOR` đang hoạt động của đơn vị được bổ sung hồ sơ; chỉ `LEAD` được mời thành viên theo QT2.
- API-80 chỉ đổi vai trò hoặc thu hồi thành viên khi đơn vị `APPROVED`.
- API-79 đối chiếu thành viên hiện có theo email tài khoản hoặc `schoolEmail` đã xác minh; API-81 chấp nhận lời mời khi một trong hai địa chỉ khớp. Không tự nâng `systemRole` hay khôi phục membership đã thu hồi.
- Người được mời đã có tài khoản nhận thêm thông báo trong ứng dụng, dẫn tới `/invitations` để chấp nhận bằng API-204. API này tra theo mã lời mời, không cần token, và vẫn bắt buộc email tài khoản hoặc email trường khớp lời mời. Worker ghi thông báo trước khi gửi thư, chỉ ở kênh trong ứng dụng và không chứa token.
- Lời mời có hạn 7 ngày. Sau ít nhất 60 giây, mời lại thu hồi lời cũ, tạo lời mới và Outbox trong một transaction. Worker sinh token ngẫu nhiên mới mỗi lần gửi, lưu hash; link trước hết hiệu lực.

### ADR-35 · Phân xử Giám khảo dưới khóa cuộc thi và dùng lịch sử COI (T-062)

- **Bối cảnh:** API-98/99/100 và API-170 cùng thay đổi trạng thái phân công, rà soát COI hoặc điểm. Nếu cạnh tranh với khai báo COI, thay roster, thu hồi lời mời, lịch mentor hoặc công bố kết quả, hệ thống có thể chấm bài cho người không đủ điều kiện hoặc mở điểm đã công bố.
- **Quyết định:** các writer T-062 khóa dòng competition trước rồi mới xác minh membership BTC, lời mời, assignment/score và ghi audit/outbox trong cùng transaction `READ COMMITTED`. Tách quyết định QT9 thành hàm thuần trong `packages/core`; Web tải declaration marker, team conflict, kết quả review còn đúng version/roster và mentor history sau khi giữ khóa. API-98/99/100 không dùng dữ liệu client để xác định competition/team.
- **Lịch sử:** rà soát khoa lưu append-only theo version declaration và snapshot ID membership, để roster đổi hoặc thành viên rời rồi gia nhập làm kết luận cũ mất hiệu lực. Bảng mentor tối thiểu được thêm để đọc lịch sử `BOOKED`/`DONE` theo đội; writer đặt lịch API-43/API-94 vẫn thuộc task cố vấn và phải dùng cùng khóa competition trước khi tạo/đổi booking.
- **Mở khóa điểm:** API-100 chỉ nhận score và assignment đang `LOCKED`, chuyển score sang `UNLOCKED` và assignment về `IN_PROGRESS`; giữ nội dung điểm, ghi actor/lý do/audit và Outbox cho Giám khảo. Kết quả `STAGED` cho phép mở lại; `PUBLISHED` tại đúng vòng chặn thao tác. Từ 25/12/2026, API-99 thay được người chưa khóa điểm cả trước hạn chấm, để xử lý giám khảo báo bận; bảng điểm đã khóa thì không thay.
- **Hệ quả:** khóa competition tuần tự hóa các writer judging/COI cùng cuộc thi, giảm throughput ghi nhưng tránh thứ tự khóa ngược giữa bài/đội/mentor. T-060/API-87 dùng helper minimum chung; T-063 phải dùng cùng khóa khi chấm/khóa điểm/công bố. Cần chạy test race/rollback trên PostgreSQL trước khi coi DoD hoàn tất.
- **Cập nhật 24/12/2026:** API-110 và API-111 chỉ đọc nên không giữ khóa competition nữa, mà đọc trong một transaction `REPEATABLE READ`. Trước đó mỗi lượt xem đều khóa cả cuộc thi, nên các Giám khảo phải chờ nhau. Writer giữ nguyên thứ tự khóa ở trên. Khai báo COI có hiệu lực với mọi lượt xem bắt đầu sau khi khai báo được lưu.

### ADR-36 · Kết quả kiểm tra URL chính thức theo phiên bản (T-088)

- Bản nháp có thể đổi hoặc xóa dòng `submission_links` sau khi nộp. Thêm một cột JSONB nullable `submissions.official_link_check` để giữ kết quả kiểm tra, phạm vi sửa và dấu vết xử lý hết hạn theo phiên bản chính thức. Cột này cho phép Worker và API-36 xử lý cả khi dòng nháp đã biến mất. Manifest đã chốt luôn bất biến.
- Worker ghi kết quả, thông báo trong ứng dụng, hạn sửa 24 giờ và sự kiện hết hạn trong một giao dịch. Outbox gửi email theo cấu hình hiện tại. Cả Worker lẫn API-36 kiểm lại trạng thái bên trong cùng khóa giao dịch của bài nộp sau khi hoàn tất kiểm tra mạng.
- T-060 phát sự kiện khi chuẩn bị chấm và chịu trách nhiệm chuyển vòng sang `JUDGING` theo QT9. Xem [hợp đồng tích hợp T-088](../design/09-submission-link-recheck.md).

### ADR-37 · Khởi tạo bản nháp đầu `DROP_TAKEAWAY` tại `API-167` (T-099)

- **Bối cảnh:** Khi phòng `ONE_ON_ONE` chốt `TEAM_FORMED` (`T-098`), hệ thống tạo đội `source = DROP_SESSION`, gắn `teams.created_from_room_id` (`FK drop_rooms.id ON DELETE SET NULL`), ghi `teams.project_summary` và tạo `TakeawayCard` riêng tư cho từng người (QT11). Tại thời điểm chốt phòng, cuộc thi có thể chưa có vòng `OPEN`, đã quá hạn nộp hoặc chưa rõ vòng dự thi; tạo `Submission` ngay trong `resolveDropRoom` có nguy cơ vi phạm điều kiện vòng thi (B02, QT7) hoặc tạo hồ sơ không mong muốn.
- **Lựa chọn:** Theo [xác nhận ngày 18/12/2026 trên PR #311](https://github.com/cat1454/UD_NEXUS/pull/311#issuecomment-7836518269), giữ việc ghi phiên bản 1 (`source = DROP_TAKEAWAY`) tại **API-167** (`POST /api/v1/teams/{teamId}/rounds/{roundId}/submission`) bên trong cùng transaction khóa đội (`lockTeamForUpdate`). Hệ thống kiểm tra đầy đủ điều kiện mở vòng (`checkRoundAllowsSubmissionInit`) và chỉ nạp tối đa một lần khi tạo mới hồ sơ đầu tiên của đội `DROP_SESSION` (`inserted.count > 0` và chưa có hồ sơ nào khác của đội).
- **Nguồn dữ liệu & biên kiểm duyệt / D15 (QT5, QT11):** Chỉ nạp khi xác minh đủ `teams.created_from_room_id IS NOT NULL`, `drop_rooms.kind = 'ONE_ON_ONE'`, `outcome = 'TEAM_FORMED'` và `drop_rooms.created_team_id = teams.id`. Nội dung nạp chỉ gồm đề bài (`promptSnapshot` → `problemStatement`) và các tin `USER` đã ghim đang hiển thị, không gắn cờ PII (`isPinned = true`, `isHidden = false`, `piiFlagged = false` → `proposedSolution`), cắt theo trần 20.000 đơn vị UTF-16 tại ranh giới cặp surrogate hợp lệ. **Không** đọc `TakeawayCard` riêng tư và **không** fallback sang `teams.project_summary`:
  - Tin đã ghim lúc chốt phòng nhưng sau đó bị kiểm duyệt ẩn (`isHidden = true`) sẽ không xuất hiện trong bản nháp `DROP_TAKEAWAY`.
  - Khi tin nhắn phòng đã bị Worker dọn theo `purge_after` sau 90 ngày (D15) nhưng metadata `drop_rooms` vẫn còn hợp lệ, `API-167` chỉ nạp đề bài (`problemStatement`), không kéo lại tin cũ từ `project_summary`.
  - Khi phòng nguồn đã bị xóa (FK `created_from_room_id` chuyển `NULL` theo `ON DELETE SET NULL`) hoặc thiếu liên kết ngược (`created_team_id != teams.id`), `API-167` vẫn trả `201` với bản nháp `DRAFT` trống (`currentVersion = 0`, không tạo phiên bản `DROP_TAKEAWAY`).
- **Hệ quả:** Gọi `API-167` đồng thời hoặc gọi lại sau khi đội chỉnh sửa luôn idempotent, không tạo trùng phiên bản, không ghi đè dữ liệu đội đang soạn và không lặp lại sang vòng thi sau; phiên bản `DROP_TAKEAWAY` không bị xóa khi prune `AUTOSAVE` theo T-055.

### ADR-38 · Quét PDF thể lệ cuộc thi (T-060, API-86)

> Phần ClamAV đã được thay bằng kiểm cấu trúc PDF ở ADR-53.

- API-86 thuộc B02, không mở rộng tải tệp bài nộp của đội trong ADR-11. TV1 [đề xuất chốt ClamAV tự vận hành](https://github.com/cat1454/UD_NEXUS/issues/60#issuecomment-7857220564) (clamd, INSTREAM) sau nghiệm thu, thay vì tải PDF tới bên thứ ba. Cấu hình `RULES_PDF_CLAMAV_HOST` và `RULES_PDF_CLAMAV_PORT` (mặc định 3310) trên Web. Chỉ kết quả quét sạch mới cho phép ghi S3, không dùng scanner giả hay bỏ qua quét khi thiếu cấu hình, hết thời gian hoặc dịch vụ lỗi.
- Cấu hình đã nghiệm thu: clamd trên mạng riêng chỉ Web được truy cập; TCP không có TLS/xác thực, tuyệt đối không publish cổng scanner ra Internet. Cập nhật cơ sở chữ ký qua FreshClam; bật `ScanPDF`, `AlertEncrypted`, `AlertExceedsMax`; `StreamMaxLength` và `MaxFileSize` 25 MiB, `MaxScanSize` 150 MiB. API vẫn giới hạn đúng 20 MiB. Tham khảo [tài liệu ClamD](https://docs.clamav.net/manual/Usage/ClamdProtocol.html) và [tài liệu quét](https://docs.clamav.net/manual/Usage/Scanning.html).
- **Nghiệm thu ngày 19/12/2026:** [kết quả của TV1 trên commit 65cdb688](https://github.com/cat1454/UD_NEXUS/pull/323#issuecomment-7857219805), gọi trực tiếp route PUT qua Vitest với PostgreSQL, MinIO và ClamAV 1.5.5 thật trong Docker riêng (daily 28215), đạt 6/6: PDF sạch (200), PDF đúng 20 MiB (200), chữ ký thử vô hại bị scanner từ chối (400 INVALID_FILE_TYPE), PDF mã hóa (400 INVALID_FILE_TYPE), PDF quá 20 MiB một byte (400 FILE_TOO_LARGE), clamd ngừng hoạt động (500 INTERNAL_ERROR). Sau hai lần upload thành công chỉ còn 1 object và 2 audit upload; SHA-256 nội dung tải lại khớp tệp gửi. Sau từng ca lỗi, DB key, nội dung/danh sách object và audit không đổi. Chưa kiểm tra bằng trình duyệt.
- Compose hiện truyền cấu hình tới Web, không tự triển khai image clamd trong PR này; cấu hình scanner thật cần áp dụng khi triển khai theo phương án trên. Nếu chưa có clamd hoặc kết nối/lệnh lỗi, API-86 trả 500, không ghi S3/DB. Việc nghiệm thu kỹ thuật không thay thế approve và CI trên commit mới nhất.

### ADR-39 · So sánh điểm chưa làm tròn (T-064)

- **Bối cảnh:** T-063 lưu điểm từng bảng ở độ chính xác hai chữ số để hiển thị. Dùng các giá trị đã làm tròn để tổng hợp có thể đổi thứ tự xếp hạng.
- **Quyết định:** B08 so sánh tỷ số tính từ điểm gốc bằng tích chéo số nguyên. Xét trung bình toàn bộ rồi lần lượt xét trung bình từng tiêu chí theo ưu tiên QT9. Chỉ làm tròn khi ghi hoặc trả điểm. Với cuộc thi cũ, BTC quyết định khi vẫn hòa và phải ghi lý do. Với cuộc thi áp dụng J06, thực hiện theo ADR-40.
- **Hệ quả:** Thứ hạng có thể khác nhau dù điểm hiển thị giống nhau. Lưu dự thảo dùng cùng khóa cuộc thi với chấm điểm và khóa vòng khi ghi kết quả. T-065 cần giữ thứ tự khóa cuộc thi rồi đến vòng.

### ADR-40 · Xét chọn theo vòng và xác nhận độc lập (T-332–340)

- **Phạm vi.** Mở rộng B08, B09 và QT9 cho các cuộc thi mới. J06 áp dụng cho cả ba mẫu cuộc thi, từ vòng đầu đến vòng cuối. BTC công khai quy tắc trước khi mở đăng ký. Các cuộc thi đã tạo giữ quy trình cũ.
- **Quyết định.** Hội đồng quyết định thứ tự nếu vẫn hòa sau khi xét các tiêu chí. Hội đồng được chọn đội xếp sau thay đội xếp trước theo thể lệ, dù chênh lệch bao nhiêu điểm. BTC lưu riêng lý do phá hòa và giải trình lựa chọn khác thứ hạng, kể cả khi các đội đều đạt giải nhưng giải Nhất, Nhì, Ba không theo thứ hạng. Mỗi giải chỉ có một tên: Nhất, Nhì, Ba (lưu là GOLD, SILVER, BRONZE) dùng tên chuẩn, giải khác do BTC đặt tên và không xếp hạng. Cả hai chỉ dùng nội bộ. Nếu còn vòng sau phải chọn ít nhất một đội đi tiếp. Vòng cuối chỉ xét giải.
- **Trách nhiệm.** BTC lập dự thảo theo kết luận Hội đồng. Một Trưởng BGK đủ điều kiện với tất cả các đội trong vòng và khác người lập xác nhận hoặc trả lại kèm lý do. BTC công bố đúng phiên bản đã duyệt. Không bỏ phiếu điện tử.
- **Căn cứ.** [AI Arena Việt Nam](https://ai-arena-vietnam.vnu.edu.vn/the-le) xét tiêu chí ưu tiên trước khi hội ý nếu hòa. [New Venture Competition](https://business.unl.edu/student-resources/center-entrepreneurship/competitions-and-events/new-venture/) cho phép hội đồng chọn khác thứ hạng. Dự án giữ nguyên điểm, lưu giải trình riêng và không dùng ngưỡng chênh lệch cố định.
- **Triển khai.** Áp migration trước, cập nhật Worker trước Web để Worker cũ không công bố lịch mới. Bật quy trình cho cuộc thi mới khi triển khai Web. Khi quay lui phải dừng nhận lịch và giữ Worker có kiểm tra phê duyệt cho tới khi giải quyết hết lịch của các cuộc thi mới.
- **Nghiệm thu.** Ba vòng, một nhóm đồng điểm, chọn đội hạng 4 thay hạng 3, thử trả lại và duyệt lại. Kiểm tra quyền nộp vòng sau và việc không lộ lý do ở hai lớp. Theo dõi audit COUNCIL_DRAFT_SAVED, COUNCIL_APPROVE, RESULTS_APPROVAL_INVALID và RESULTS_SCORES_NOT_FINALIZED.

### ADR-41 · Nhất quán tệp dự thi giữa PostgreSQL và S3 (T-083)

- PostgreSQL quyết định tệp nào còn thuộc hồ sơ. PUT ghi ý định dọn tệp trước khi gửi object, rồi lưu metadata và đóng ý định trong cùng transaction. Nếu giao dịch gián đoạn, Worker dọn object mồ côi sau hai phút, vượt thời hạn gửi PUT. API-38 DELETE kiểm tra mọi manifest dưới cùng khóa với T-058, sau đó xóa metadata và ghi sự kiện Outbox trong một transaction.
- DELETE chỉ trả 204 khi S3 xác nhận xóa. Lỗi hoặc tiến trình dừng sau commit để lại sự kiện cho Worker retry. Worker kiểm lại metadata dưới khóa hồ sơ trước khi xóa idempotent theo key. Cách này bảo vệ manifest khi PostgreSQL rollback. Object riêng tư có thể còn trong kho trong lúc retry. Khi Outbox hết số lần thử, người vận hành xử lý sự kiện `FAILED`.
- Web và Worker dùng chung adapter S3-compatible, mở rộng bộ ký SigV4 của T-019 cho PUT/DELETE và tải luồng. Xác thực ngay chữ ký tệp, kiểm thêm metadata ZIP/OPC có giới hạn cho PPTX. Dữ liệu mới ở `PENDING` và API tải về chỉ trả tệp `CLEAN`.

### ADR-42 · Xóa tài khoản theo yêu cầu (T-046, QT12)

- **Thay nội dung (Phú chốt 22/12/2026).** Bài và bình luận Bảng tin, tin nhắn ở phòng Phiên ghép đội và hai loại kênh, Thẻ tổng kết, nhận định đăng ký cá nhân và đồ án đổi thành "[Nội dung đã xóa theo yêu cầu]". Không chọn cách giữ câu chữ và chỉ cắt danh tính, vì nội dung có thể chứa tên hoặc số điện thoại. Dòng dữ liệu, khóa ngoại, bài nộp của đội, điểm, kết quả và nhật ký giữ nguyên. Nội dung còn báo cáo `OPEN`/`AUTO_HIDDEN` được giữ, Worker thay nốt khi báo cáo kết luận.
- **Từ chối khi còn trách nhiệm (Phú chốt 22/12/2026).** Từ chối và nêu lý do nếu người gửi là Trưởng nhóm của đội còn thành viên khác khi cuộc thi chưa công bố kết quả, hoặc là chủ nhiệm đề tài NCKH đã nộp mà chưa đóng. Đề tài còn `DRAFT` không chặn, vì chưa có thao tác bỏ bản nháp nên chặn sẽ khiến họ không bao giờ xóa được tài khoản.
- **Lối đi hiện có.** Trưởng nhóm chuyển quyền bằng API-27, chỉ trong thời gian được đổi thành viên và chưa có giao diện. Chưa có thao tác rút đội, chuyển chủ nhiệm hay công cụ để Quản trị viên bàn giao thay; vì vậy câu từ chối hướng người dùng liên hệ Quản trị viên, và Quản trị viên phải xử lý thủ công cho tới khi có công cụ.

### Quét mã độc tệp dự thi (T-084)

> Phần ClamAV đã được thay bằng kiểm cấu trúc PDF ở ADR-53. Cách Worker nhận sự kiện và cập nhật có điều kiện vẫn dùng cho tệp `PENDING` cũ.

- API-37 lưu tệp `PENDING` và sự kiện `SUBMISSION_FILE_SCAN` trong cùng giao dịch. Worker dùng lượt Outbox riêng cho tệp để lỗi ClamAV không chiếm lượt gửi thông báo. Khi khởi động, Worker bổ sung sự kiện còn thiếu cho các tệp `PENDING` từ T-083 theo khóa idempotency của từng tệp.
- Worker chuyển luồng S3 sang clamd bằng `INSTREAM` và đối chiếu kích thước cùng SHA-256 của bản tải lên. Chỉ phản hồi đầy đủ mới cập nhật `PENDING` thành `CLEAN` hoặc `INFECTED`. Lỗi kho, sai dữ liệu, timeout hoặc lỗi Scanner giữ tệp `PENDING` và dùng retry Outbox. API-38 giữ quyền tải trên manifest chính thức và bảo vệ xóa theo QT12. Cập nhật có điều kiện theo bản ghi hiện hành nên kết quả đến muộn không khôi phục tệp đã xóa.

### ADR-43 · Web Push trước, email dự phòng (T-085)

- **Bối cảnh:** N12 yêu cầu email là kênh dự phòng khi không có Web Push, còn API-75 cho bật cả hai kênh cho cùng một nhóm sự kiện.
- **Quyết định:** Với người đã bật `WEB_PUSH`, Worker gửi push trước. Ít nhất một thiết bị nhận được thì không gửi email. Chưa đăng ký thiết bị, đăng ký hết hiệu lực, dịch vụ push lỗi hoặc máy chủ chưa đặt `VAPID_*` thì gửi email ngay trong lượt đó, nếu người dùng không tắt email. Người đã tắt email thì push được thử lại qua Outbox khi lỗi tạm thời.
- **Đã cân nhắc:** Gửi cả hai kênh thì báo trùng mỗi sự kiện và email không còn là dự phòng. Gửi email khi người dùng đã tắt email thì trái lựa chọn của họ.
- **Hệ quả:** Dịch vụ push nhận thông báo không có nghĩa người dùng đã đọc; bản đầy đủ luôn có trong Trung tâm thông báo. Push có thể gửi lặp khi Worker dừng giữa chừng, thiết bị thay thông báo cũ nhờ cùng `tag`. Worker chỉ gọi tới danh sách máy chủ push cố định để chống SSRF; trình duyệt dùng máy chủ khác phải bổ sung vào danh sách này.

### ADR-44 · Cây đơn vị Đoàn – Hội và phân quyền theo phạm vi (T-430)

> [ADR-55](#adr-55--cấp-đơn-vị-cấp-đhđn-và-tự-duyệt-sau-15-ngày-24122026) thay phần: Quản trị duyệt hồ sơ, mốc 7 ngày, đơn vị quản lý của CLB, để tạm dừng đơn vị sau demo. Phần còn lại giữ nguyên.

- **Bối cảnh:** Mọi hồ sơ đơn vị dồn về Quản trị ĐHĐN và quyền BTC áp cho cả đơn vị. Thực tế ĐHĐN có Đoàn và Hội Sinh viên song song ở hai cấp; CLB thuộc Đoàn hoặc Hội tùy nơi.
- **Quyết định:** Mỗi đơn vị lưu tối đa một cấp trên trực tiếp bằng khóa ngoại tới chính bảng `organizer_units`, không cố định số cấp. CLB tự chọn Đoàn trường hoặc Hội Sinh viên trường. Duyệt một cấp, xem nhiều cấp, cấp trên không sửa cuộc thi hay kết quả. Quản trị ĐHĐN nằm ngoài cây, duyệt khi không có cấp trên hoạt động hoặc hồ sơ chờ quá 7 ngày. Quyền BTC chuyển dần sang từng cuộc thi, gắn với tài khoản cá nhân. Người trong BTC của một cuộc thi không làm giám khảo cho chính cuộc thi đó.
- **Đã cân nhắc:** Vai trò "Quản trị trường" thì không khớp hai nhánh Đoàn và Hội. Cố định ba cấp thì không chứa được Đoàn Trường Y Dược, đơn vị nằm dưới Đoàn Cơ quan ĐHĐN. Dùng email chung làm tài khoản Chủ trì thì nhật ký không chỉ ra người thao tác và khó thu hồi. Cấm cả đơn vị làm giám khảo thì Đoàn trường hoặc CLB nhỏ khó mời đủ hai giám khảo mỗi bài, nên chỉ loại người thuộc BTC của cuộc thi. Cho cấp trên duyệt từng cuộc thi thì thêm một bước chờ dù đơn vị đã được duyệt.
- **Hệ quả:** Cần chặn vòng lặp và truy vấn cây khi xem số liệu nhiều cấp. `university_id` phải cho phép trống với đơn vị cấp ĐHĐN. Đơn vị cũ chưa gắn cấp trên vẫn hoạt động. Tạm dừng đơn vị và chuyển đơn vị quản lý để sau demo. Ma trận, chỗ lệch và ca kiểm thử nằm ở [10 · Phân quyền toàn hệ thống](../design/10-phan-quyen-toan-he-thong.md).

### ADR-45 · Kết xuất Chứng nhận thành tích bằng SVG và resvg (T-118, N10)

- **Bối cảnh:** Đội đạt giải tải chứng nhận dạng ảnh, dấu tiếng Việt phải đúng. Image Docker của Worker không cài phông nào.
- **Quyết định:** Giao dịch công bố ghi một sự kiện Outbox `CERTIFICATE_RENDER` cho mỗi kết quả `AWARDED`. Worker dựng SVG, chuyển sang PNG bằng `@resvg/resvg-js` với đúng hai tệp phông Be Vietnam Pro cài từ npm, ghi lên kho tệp rồi mới điền `certificate_key`. Chứng nhận ghi tên đội, trường, giải, cuộc thi và ngày công bố, không ghi tên thành viên.
- **Đã cân nhắc:** Chạy Chromium để chụp trang HTML thì image nặng thêm vài trăm MB. `sharp` lấy phông qua cấu hình hệ thống nên ảnh khác nhau giữa các máy. Vẽ trong Web lúc người dùng bấm tải thì trái thiết kế "Worker kết xuất" và làm chậm yêu cầu.
- **Hệ quả:** Tên đội dùng chữ ngoài phông (chữ Hán, biểu tượng cảm xúc) sẽ thiếu ký tự đó trên ảnh. Muốn có tên từng thành viên thì phải bổ sung cách sửa ảnh khi có người xóa tài khoản (QT12). Khi khởi động, Worker tạo bù chứng nhận cho kết quả cũ và thử lại lượt đã hỏng.

### ADR-46 · Thay tệp sau khi nộp và đội một người rút khỏi cuộc thi (T-117, QT7, U06)

- **Bối cảnh:** Tệp đã nằm trong một lần nộp chính thức không xóa được, mà lần nộp sau lại gồm mọi tệp của hồ sơ. Đội nộp nhầm tệp không thay được, đủ 5 tệp thì không tải thêm được, trái QT7 cho nộp nhiều phiên bản trước hạn. Trưởng nhóm của đội một người cũng không rời được vì không có ai để chuyển giao, nên không vào được đội khác trong cuộc thi.
- **Quyết định:** Thêm `submission_files.removed_at`. Bỏ tệp đã nộp chỉ đưa tệp ra khỏi hồ sơ và các lần nộp sau; bản ghi và tệp trong kho giữ nguyên cho lần nộp cũ. Trưởng nhóm là người duy nhất được rời đội, khi đó đội chuyển sang `WITHDRAWN`, mã mời, tin tuyển và đơn đang chờ đóng theo.
- **Đã cân nhắc:** Cho chọn từng tệp khi nộp thì thêm một bước mà người dùng dễ bỏ sót. Xóa hẳn đội một người thì mất bài đã nộp và lịch sử cố vấn dùng để kiểm xung đột lợi ích.
- **Hệ quả:** Mỗi hồ sơ lưu tối đa 30 tệp, tính cả tệp đã bỏ. Đội đã rút không mở lại được; tên đội vẫn được giữ trong cuộc thi nên đội mới phải đặt tên khác.

### ADR-47 · Kho S3 trong bộ nhớ cho máy chủ Playwright E2E khi thiếu MinIO (T-165)

- **Bối cảnh:** Các shard E2E trên GitHub Actions chỉ dựng PostgreSQL và Redis, không dựng container MinIO. Trước đây E2E của NCKH phải chặn `page.route` trên `API-142` rồi ghi thẳng CSDL nên không kiểm được luồng `multipart/form-data` thật và tải tệp `API-155` từ trình duyệt.
- **Quyết định:** Trong `apps/web/e2e/start-server.mjs`, chỉ khi cả `S3_ENDPOINT` lẫn `S3_ACCESS_KEY_ID` đều chưa được cấu hình, máy chủ E2E bật một cổng HTTP S3 tối giản trên `127.0.0.1` (`PUT` / `GET` / `DELETE` trong `Map` bộ nhớ, `unref()`) và gán biến môi trường `S3_*` tương ứng cho tiến trình Next.js standalone. Khi môi trường đã cấu hình sẵn MinIO/S3 thì giữ nguyên, không can thiệp.
- **Đã cân nhắc:** Thêm dịch vụ MinIO vào cả ba shard E2E làm tăng thời gian khởi động CI cho các spec không dùng tệp; tiếp tục giả lập bằng `page.route` thì bỏ sót kiểm tra chữ ký tệp, giới hạn dung lượng và header bảo mật (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`) ở tầng E2E.
- **Hệ quả:** Bộ E2E nghiệm thu (`T-165`) chạy xuyên suốt qua Route Handler thật của `API-142` và `API-155` trên cả máy cá nhân lẫn CI mà không phát sinh container phụ; dữ liệu tệp E2E tự giải phóng khi tiến trình máy chủ kết thúc.

### ADR-48 · Chốt bốn quy tắc sau kiểm thử staging (23/12/2026)

- **Bối cảnh:** Kiểm thử staging cho thấy bốn chỗ đặc tả không nêu rõ: người bị Quản trị viên từ chối xác minh vẫn lập được đội, đội đã nộp bài mất điều kiện khi có người rời mà không ai được cảnh báo, BTC gửi nhắc hạn liên tiếp được, và hồ sơ nghiên cứu chuyển bước mà không ai nhận thông báo.
- **Quyết định (Phú giao chốt 23/12/2026, nhóm xem lại trên PR):**
  - Người bị Quản trị viên từ chối xác minh không tạo hoặc vào đội, kể cả qua đơn xin, liên hệ, đề tài NCKH và Phiên ghép đội, cho tới khi được xác minh lại. Xác minh bằng email trường gỡ chặn ngay. Sửa MSSV chỉ đưa hồ sơ về hàng chờ. Đội đã có và hồ sơ NCKH không bị ảnh hưởng.
  - Vẫn cho rời hoặc loại thành viên trước hạn nộp (ADR-34). Hộp xác nhận nêu rõ đội còn thiếu bao nhiêu người hoặc trường khi đội đã nộp bài.
  - Mỗi nhóm của một vòng chỉ nhắc hạn một lần trong 60 phút, tính chung cả BTC.
  - Mỗi lần hồ sơ NCKH chuyển bước thì báo người phải xử lý tiếp và người đang chờ kết quả. Thông báo không chép lý do trả hồ sơ.
- **Đã cân nhắc:** Gỡ chặn ngay khi sửa MSSV thì đổi một ký tự là qua. Cấm rời đội sau khi nộp thì trái ADR-34. Giới hạn nhắc hạn theo từng người gửi thì hai người trong BTC vẫn nhắc trùng.
- **Hệ quả:** Quy tắc thứ nhất và thứ tư bổ sung ngoài đặc tả gốc. BTC từ chối danh tính ở B12 không lưu trạng thái nên không gây chặn.

### ADR-49 · Realtime chạy nhiều tiến trình sau một cổng, chỉ nhận WebSocket (23/12/2026)

- **Bối cảnh:** Giờ mở Phiên ghép đội dồn người vào cùng lúc. Bản một tiến trình đạt khoảng 500 kết nối mỗi giây và làm rớt 5–20% khi 10.000 người vào cùng lúc, dù máy còn nhân CPU rảnh.
- **Quyết định:** `REALTIME_PROCESSES` cho phép chạy 1–16 tiến trình trong cùng container, cùng nghe cổng 4001. Mặc định vẫn là 1. Máy chủ bỏ long-polling. Tra phiên lúc bắt tay gộp lô, không lưu đệm.
- **Đã cân nhắc:** Nhiều container sau nginx thì phải khai báo thêm service và sửa cấu hình proxy của ĐHĐN. Giữ long-polling thì cần sticky session. Lưu đệm phiên thì nhanh hơn nhưng phiên bị thu hồi vẫn vào được cho tới khi hết hạn đệm.
- **Hệ quả:** Mạng nào chặn WebSocket thì không dùng được phần thời gian thực, giống trước đây vì Web vốn chỉ dùng WebSocket. Bốn tiến trình cần khoảng 1 GB RAM và 40 kết nối PostgreSQL, nên máy 8 GB giữ một tiến trình.

### ADR-50 · Bổ sung giới hạn tần suất theo tài khoản, không theo IP (23/12/2026)

- **Bối cảnh:** Các ngưỡng trong đặc tả đã có, nhưng kiểm tra trước và nộp bài gọi ra ngoài tới 20 liên kết mỗi lần mà không giới hạn số lần, mời thành viên đơn vị gửi email không giới hạn, và Realtime chỉ giới hạn tin nhắn.
- **Quyết định:**
  - Kiểm tra trước, nộp bài và sửa liên kết dùng chung 10 lần/phút/tài khoản. Mời thành viên đơn vị 10 lần/phút/tài khoản.
  - Mọi request ghi đã đăng nhập có mức trần 300 lần/phút/tài khoản, đếm trong guard sau khi CSRF đạt. Route mới tự được bảo vệ.
  - Mỗi kết nối Realtime gửi tối đa 20 sự kiện/10 giây. Mỗi tài khoản mở tối đa 10 kết nối ở một namespace, riêng `/connections` là 40 vì một tab có thể mở 8 kết nối.
- **Đã cân nhắc:** `limit_req` ở nginx hoặc ngưỡng thấp theo IP thì chặn nhầm cả trường dùng chung một IP. Đếm kết nối trong Redis thì chính xác khi có nhiều tiến trình, nhưng thêm lượt gọi vào mỗi lần bắt tay và phải dọn số đếm khi tiến trình chết.
- **Hệ quả:** Thêm một lượt gọi Redis cho mỗi request ghi. Redis lỗi thì cho qua như ADR-28. Chạy N tiến trình Realtime thì số kết nối tối đa mỗi tài khoản gấp N lần.

### ADR-51 · Gửi lý do từ chối xác minh cho sinh viên (24/12/2026)

- **Bối cảnh:** Trang Thẩm định ghi là người nhận có thông báo kèm lý do, nhưng API-120 chỉ ghi nhật ký. Sinh viên bị từ chối không được báo, lại không xem được lý do ở màn nào, trong khi bị chặn tạo và vào đội (ADR-48).
- **Quyết định:** API-120 báo kết quả cho sinh viên trong cùng giao dịch. Khi từ chối, thông báo kèm nguyên văn lý do và cách xử lý. Khi xác minh, ghi chú đối chiếu chỉ nằm trong nhật ký. Hộp thoại từ chối nói rõ là lý do sẽ gửi cho sinh viên.
- **Đã cân nhắc:** Không chép lý do như thông báo NCKH ở ADR-48. Ở NCKH người nhận mở hồ sơ là thấy lý do, còn ở đây không có màn nào để xem.
- **Hệ quả:** Thông báo thuộc nhóm `ROLE_EVENTS` nên sinh viên chỉ nhận trong ứng dụng, không có email. Quản trị viên không ghi thông tin của người khác vào ô lý do. API-106 của Ban tổ chức xem ADR-52.

### ADR-52 · Báo cho sinh viên khi Ban tổ chức xét xác minh (24/12/2026)

- **Bối cảnh:** ADR-51 mới áp dụng cho API-120. Khi Ban tổ chức xét ở API-106, quyết định và lý do chỉ nằm trong nhật ký. Người đã khai MSSV cũng không sửa được trên giao diện, dù API-08 cho phép.
- **Quyết định:** API-106 báo kết quả trong cùng giao dịch, kèm tên cuộc thi; khi từ chối thì gửi nguyên văn lý do. Trang Đội cho người chưa xác minh sửa trường và MSSV, không chỉ nhập mã OTP.
- **Đã cân nhắc:** Không dùng lại câu của API-120, vì Ban tổ chức từ chối không chặn tạo và vào đội (ADR-48). Không gộp nhiều lần từ chối thành một thông báo, vì lý do mỗi lần có thể khác.
- **Hệ quả:** Thông báo chỉ hiện trong ứng dụng như ADR-51. Thành viên Ban tổ chức không ghi thông tin của người khác vào ô lý do.

### ADR-53 · Kiểm cấu trúc PDF thay ClamAV, tệp dự thi chỉ nhận PDF (24/12/2026)

- **Bối cảnh (T-532):** ClamAV giữ khoảng 0,95 GB RAM cả lúc nghỉ, lên khoảng 1,6 GB khi thử bộ chữ ký mới, và chiếm 3 trong 6,4 GiB giới hạn RAM của staging. Số tệp cần quét lại rất ít.
- **Chọn:** tệp dự thi (API-37) và thể lệ (API-86) chỉ nhận PDF. Web kiểm ngay khi nhận và từ chối PDF mã hóa, không đọc được cấu trúc, có JavaScript, lệnh mở chương trình hoặc tệp khác, gửi biểu mẫu, đa phương tiện, XFA hoặc tệp đính kèm. Slide, ảnh, video dùng đường dẫn Google Drive theo QT8.
- **Cách kiểm:** `packages/core/src/submission/pdf-check.ts` đọc từ mọi vị trí có object, không tin bảng xref, và mở cả object stream nén. Giá trị mà mỗi trình đọc có thể hiểu một kiểu thì bị từ chối. Tổng dữ liệu phải đọc, dung lượng giải nén và độ lồng đều có giới hạn. PDF 15 MB mất khoảng 10 ms trên máy phát triển; tệp 19 MB cố tình gây tải mất khoảng 2 giây và không khựng quá 0,5 giây.
- **Được:** giảm khoảng 1 GB RAM dùng thật và 3 GiB giới hạn, bỏ một dịch vụ và kết nối tải chữ ký, người nộp biết lý do ngay. **Mất:** tệp không còn được đối chiếu với danh sách mã độc đã biết; cách này không nhận ra tệp khai thác lỗi của chính trình đọc PDF; đội phải xuất slide và ảnh sang PDF.
- **Giảm rủi ro còn lại:** tệp luôn tải về dạng attachment kèm `nosniff`, chỉ người có quyền mới tải được. Người chấm nên mở bằng trình duyệt hoặc trình đọc PDF đã cập nhật.
- **Tệp cũ:** tệp đã `CLEAN`, kể cả PPTX và ảnh, giữ nguyên quyền tải. Tệp còn `PENDING` được Worker kiểm bằng cách mới; tệp khác PDF còn `PENDING` chuyển `INFECTED` để đội thay bằng PDF.
- **Phương án không chọn:** hạ giới hạn ClamAV xuống 2 GiB (RAM dùng thật không giảm); nộp tất cả qua Drive (đội thay được nội dung sau hạn, hệ thống không nhận được kết quả quét của Google).
- Báo cáo nghiên cứu khoa học trước nay không qua ClamAV và vẫn nhận PDF, PPTX, PNG, JPEG; không đổi trong T-532.

### ADR-54 · Web chạy nhiều tiến trình sau một cổng (24/12/2026)

- **Bối cảnh:** Đo trên staging với 1.000 tài khoản thử, mỗi người mở một trang khoảng 10 giây một lần. Web dừng ở khoảng 45 trang/giây: 400 người vẫn nhanh (p95 0,46 giây), 1.000 người thì p95 7,5 giây và 2,7% lỗi 504. CPU cả máy mới dùng khoảng 30%, vì Next chỉ có một tiến trình.
- **Quyết định:** `WEB_PROCESSES` cho phép chạy 1–16 tiến trình trong cùng container, cùng nghe cổng 3000. Mặc định là 1; staging và production dùng 3 vì máy có 4 nhân. Tiến trình chính ([cluster.mjs](../../apps/web/cluster.mjs)) chia kết nối, mở lại tiến trình chết và dừng cả container nếu tiến trình chết ngay lúc khởi động.
- **Đã cân nhắc:** Nhiều container `web` sau nginx thì không cần mã, nhưng production publish một cổng cố định cho proxy của ĐHĐN nên phải thêm lớp chia tải. Dùng chung bộ giám sát của Realtime thì phải biên dịch thêm một gói vào image Web, trong khi phần trùng chỉ vài chục dòng.
- **Kết quả đo ở máy phát triển (Web được dùng 8 luồng CPU):** 1, 2, 3, 4 tiến trình đạt 36, 76, 114, 142 trang/giây. Với 3 tiến trình, 1.000 người có p95 0,23 giây và không lỗi; RAM cao nhất khoảng 1 GB. Staging có ít nhân hơn nên phải đo lại sau khi triển khai.
- **Hệ quả:** Trạng thái dùng chung giữa các request phải nằm ở PostgreSQL hoặc Redis, không giữ trong bộ nhớ của Web. Ba tiến trình dùng tối đa 30 kết nối PostgreSQL; cộng Realtime và Worker vẫn dưới mức 100. Khi Web hết nghẽn, chỗ nghẽn tiếp theo là CPU của cả máy.

### ADR-55 · Cấp đơn vị cấp ĐHĐN và tự duyệt sau 15 ngày (24/12/2026)

**Trạng thái:** TV1 đã chốt ngày 24/12/2026, gồm cả điều chỉnh `QT2`. Hiện thực ở T-543.

- **Bối cảnh:** Góp ý ngày 24/12/2026 cho rằng Quản trị ĐHĐN chỉ quản lý hệ thống, không phải cấp trên của Đoàn và Hội. Cây hiện tại cũng thiếu Ban/Đơn vị tương đương, Liên chi Đoàn và Liên chi Hội.
- **Quyết định:**
  - Quản trị ĐHĐN **cấp** Đoàn Thanh niên ĐHĐN, Hội Sinh viên ĐHĐN và Ban/Đơn vị tương đương. Các đơn vị này có hiệu lực ngay, không tự đăng ký. Ban/Đơn vị tương đương không có cấp dưới.
  - Đơn vị từ cấp trường trở xuống tự đăng ký và bắt buộc chọn cấp trên. Liên chi Đoàn thuộc Đoàn trường. Liên chi Hội và CLB/Đội/Nhóm thuộc Hội Sinh viên trường.
  - Chủ trì cấp trên trực tiếp duyệt. Hệ thống nhắc một lần khi còn 3 ngày; chờ quá 15 ngày thì tự duyệt. Quản trị không duyệt thay.
  - Quản trị ĐHĐN tạm dừng và mở lại được đơn vị, có lý do. Việc này làm cùng đợt với tự duyệt, không để sau demo như ADR-44.
  - Khoa và Trường thành viên gộp vào Ban/Đơn vị tương đương.
  - Khi cấp đơn vị, Quản trị nhập email người phụ trách. Người đó nhận lời mời, đăng nhập Google và thành Chủ trì. Không thêm mật khẩu.
- **Đã cân nhắc:** Cho đơn vị cấp ĐHĐN tự đăng ký và duyệt ngay thì ai cũng mạo danh được Đoàn ĐHĐN rồi duyệt cấp dưới. Cấp tài khoản kèm mật khẩu thì phải làm thêm đổi, quên, chống dò mật khẩu, và tài khoản dễ bị dùng chung nên nhật ký không chỉ ra người thao tác. Giữ Quản trị duyệt thay thì không khớp vai trò chỉ quản lý hệ thống.
- **Được:** không hồ sơ nào kẹt vì cấp trên quên duyệt; người đứng đầu nhánh do Quản trị chọn. **Mất:** hồ sơ giả vẫn được duyệt nếu cấp trên bỏ quên 15 ngày; lời nhắc và tạm dừng đơn vị chỉ giảm bớt rủi ro này.
- **Điều chỉnh `QT2`, `A01`:** đặc tả gốc ghi hồ sơ đơn vị do Quản trị viên cấp ĐHĐN phê duyệt lần đầu. Nay đơn vị được tạo và phát hành cuộc thi khi do Quản trị cấp, được Chủ trì cấp trên trực tiếp duyệt, hoặc được hệ thống tự duyệt sau 15 ngày. Ý còn lại của `QT2` về phạm vi quyền Ban Tổ Chức giữ nguyên. Tệp đặc tả gốc không sửa; phần này theo ADR-55.
- **Hệ quả:** Cần thêm loại đơn vị, API cấp và tạm dừng đơn vị, job nhắc hạn và tự duyệt. Hợp đồng đích, dữ liệu cũ và ca kiểm thử nằm ở [10 · Phân quyền toàn hệ thống](../design/10-phan-quyen-toan-he-thong.md#9-hợp-đồng-đích-của-adr-55).

### ADR-56 · Giới hạn đề tài của giảng viên hướng dẫn và số sinh viên mỗi đề tài (24/12/2026)

**Trạng thái:** TV1 đã chốt ngày 24/12/2026.

- **Bối cảnh:** Quyết định 3226/QĐ-ĐHĐN ngày 21/9/2020 quy định mỗi người hướng dẫn tối đa 2 đề tài sinh viên trong cùng thời gian (Điều 21) và mỗi đề tài không quá 5 sinh viên (Chương II). Hệ thống chưa chặn cả hai.
- **Quyết định:**
  - Đề tài tính vào giới hạn của GVHD từ khi GVHD đồng ý (`AWAITING_UNIT`) tới khi nghiệm thu xong. Kiểm lúc chủ nhiệm gửi (`API-139`) và lúc GVHD đồng ý (`API-140`).
  - Mỗi đề tài tối đa 5 sinh viên, tính cả chủ nhiệm. Kiểm lúc mời (`API-137`) và lúc nhận lời (`API-138`). Lời mời đang chờ không giữ chỗ.
  - Hai con số là tham số môi trường, vì trường thành viên có thể có quy định riêng.
- **Đã cân nhắc:** Tính cả đề tài đang chờ GVHD xác nhận thì sinh viên gửi thử cũng chiếm hết chỗ của giảng viên. Cho lời mời giữ chỗ thì một người không trả lời làm kẹt cả đề tài.
- **Hệ quả:** Dữ liệu cũ vượt giới hạn vẫn giữ nguyên, chỉ chặn nhận thêm. Người nhận lời muộn có thể gặp lỗi đề tài đã đủ người.

### ADR-57 · Lối đăng nhập và khu làm việc riêng cho giảng viên (24/12/2026)

**Trạng thái:** TV1 đã chốt ngày 24/12/2026. Thay phần "không tự nâng `system_role` sang `STAFF`" của ADR-15; phần không tự cấp `ADMIN` giữ nguyên.

- **Bối cảnh:** Giảng viên đăng nhập lần đầu bị ghi là sinh viên và phải chờ Quản trị đổi vai trò bằng tay. 7/9 đơn vị có tên miền cán bộ riêng trong `email_domains`; VKU và ĐH Sư phạm dùng chung một tên miền cho sinh viên và giảng viên.
- **Quyết định:**
  - Trang đăng nhập có hai lối Sinh viên và Giảng viên, dùng chung nút Google. Chọn lối chỉ đổi hướng dẫn và trang đích, không cấp quyền.
  - Tài khoản chuyển từ `UNVERIFIED` sang `DOMAIN_VERIFIED` bằng email có `account_type = STAFF` thì đổi `STUDENT` sang `STAFF` trong cùng giao dịch và ghi `audit_logs`. Áp dụng cho cả đăng nhập Google (`API-02`) và OTP (`API-134`).
  - Email không đủ để tự cấp thì người dùng gửi yêu cầu (`API-215`), Quản trị duyệt ở trang Quyền hệ thống (`API-216`, `API-217`).
  - Tài khoản còn đội thi hoặc đề tài đang mở thì không đổi vai trò.
  - Mọi `STAFF` có khu Giảng viên tại `/lecturer`, kể cả khi chưa hướng dẫn đề tài nào.
  - BTC, Giám khảo và Cố vấn không có lối riêng vì quyền theo từng đơn vị, cuộc thi và được cấp qua lời mời. Lối vào Quản trị không công khai.
- **Đã cân nhắc:** Tài khoản và mật khẩu riêng cho giảng viên thì phải làm thêm đổi, quên, chống dò mật khẩu. Cho người dùng tự chọn vai trò mà không xác minh thì sinh viên tự nhận được là giảng viên. Tự cấp lại mỗi lần đăng nhập thì người bị Quản trị thu hồi quyền sẽ tự lấy lại được.
- **Hệ quả:** `email_domains.account_type` nay quyết định quyền, nên trang Tên miền email hỏi lại trước khi đặt một tên miền là Cán bộ, giảng viên, và API-121, API-122 từ chối khi tên miền đó đang có sinh viên xác minh. Lỡ khai nhầm thì sửa lại tên miền rồi thu hồi vai trò từng người theo nhật ký. Tài khoản giảng viên cũ đang ghi là sinh viên gửi yêu cầu ở `/lecturer/link`. Người gửi nhận thông báo khi được duyệt hoặc bị từ chối, kèm lý do từ chối.

### ADR-58 · Giảng viên đăng đề tài gợi ý, sinh viên ứng tuyển (24/12/2026)

**Trạng thái:** TV1 đã chốt làm ngày 24/12/2026. Giữ nguyên ADR-17: chỉ sinh viên làm chủ nhiệm.

- **Bối cảnh:** Luồng cũ chỉ đi một chiều, sinh viên tự nghĩ đề tài rồi chọn giảng viên. Giảng viên có hướng nghiên cứu nhưng không có chỗ đăng để tìm sinh viên.
- **Quyết định:**
  - Giảng viên đăng đề tài gợi ý (`API-209`), sinh viên có định danh trường gửi đơn kèm lời nhắn (`API-212`).
  - Giảng viên nhận một sinh viên (`API-213`) thì hệ thống tạo bản nháp do sinh viên làm chủ nhiệm, chọn sẵn giảng viên hướng dẫn, đóng đề tài gợi ý và từ chối các đơn còn lại. Chủ nhiệm tự mời cộng sự. Sau đó đi đúng luồng duyệt hiện có, giảng viên vẫn phải xác nhận thuyết minh.
  - Giảng viên đang hướng dẫn đủ giới hạn của ADR-56 thì chưa nhận được đơn. Bản nháp không tính vào giới hạn; khi chủ nhiệm gửi thuyết minh, giới hạn được kiểm lại.
  - Rút đơn thì gửi lại được, bị từ chối thì không gửi lại vào cùng đề tài. Đề tài đã đóng không mở lại.
  - Giảng viên chỉ thấy họ tên, trường và lời nhắn của người ứng tuyển.
- **Đã cân nhắc:** Cho giảng viên làm chủ nhiệm thì một người vừa đứng đề tài vừa duyệt, trái ADR-17. Nhận nhiều sinh viên trên một đề tài gợi ý thì phải thêm bước chọn chủ nhiệm, trong khi chủ nhiệm đã mời được cộng sự.
- **Hệ quả:** Thêm hai bảng `research_topics`, `research_topic_applications` và hai màn `SC-52`, `SC-53`. Giảng viên có thể nhận nhiều bản nháp hơn số đề tài hướng dẫn được; chủ nhiệm gửi sau khi giảng viên đủ chỗ thì phải chờ hoặc chọn người khác.

### ADR-59 · Nhận diện riêng của cuộc thi và giải phụ sau công bố (28/12/2026)

- **Bối cảnh:** Mọi cuộc thi trông giống nhau, trang kết quả chưa nổi bật đội thắng. Kết quả đã công bố thì không sửa được, trong khi Ban tổ chức thường trao thêm giải như "Đội được yêu thích nhất".
- **Quyết định:**
  - Ban tổ chức chọn màu, tải logo, hình giải thưởng và ảnh nền trang kết quả (`API-218` đến `API-220`). Không tải gì thì dùng nền theo màu cuộc thi.
  - Ảnh nền luôn nằm dưới lớp phủ tối, đủ để chữ đạt tương phản 4,5:1 kể cả khi ảnh trắng.
  - Giải phụ lưu ở bảng riêng `extra_awards`, chỉ Chủ trì trao và gỡ sau khi công bố (`API-230` đến `API-232`). Kết quả chính giữ nguyên.
- **Đã cân nhắc:** Cho sửa giải chính sau công bố thì đơn giản hơn nhưng trái `QT10`. Cho Ban tổ chức tự chỉnh độ tối của ảnh nền thì dễ ra chữ khó đọc.
- **Hệ quả:** Thêm cột vào `competitions` và bảng `extra_awards`. Giải phụ chưa có chứng nhận.

## Sổ rủi ro

Khả năng (K) và Ảnh hưởng (A) chấm từ 1 đến 3. Rà lại ở mỗi buổi review tuần.

| # | Rủi ro | K | A | Giảm thiểu | Người theo dõi |
|---|---|:-:|:-:|---|---|
| R1 | Phiên ghép đội không chịu được tải đỉnh | 2 | 3 | Khung Socket.IO ở tuần 1 (T-030), kiểm thử tải ở tuần 3 (T-087), tối ưu ở tuần 4 (T-124); có thể giới hạn số người mỗi phiên | TV1 |
| R2 | Không đủ người thật cho buổi diễn tập và demo | 2 | 2 | Phiên chạy khi ghép được 1 phòng; mời 20+ sinh viên diễn tập (T-135); dữ liệu mẫu demo (T-121) | TV5 |
| R3 | Tiến độ 6 tuần gấp, trùng dịp nghỉ Tết dương lịch | 3 | 3 | Giao 641,0/735 giờ sức chứa (đã gồm 54 giờ NCKH); task ≤ 4 giờ; AI hỗ trợ; thứ tự cắt phạm vi trong [04 · Phương pháp](04-phuong-phap.md#khi-bị-trễ) | TV1 |
| R4 | Danh sách tên miền sinh viên ĐHĐN chưa đủ hoặc email OTP xác minh rơi vào Spam của Microsoft 365 | 2 | 2 | Xác minh tên miền sinh viên cả 9 đơn vị (Google & Microsoft 365) ở T-005; dùng OTP 6 số tránh Safe Links pre-fetch + cấu hình SPF/DKIM/DMARC (`T-044`) và test gửi thực tế vào hộp thư `.udn.vn`; giữ luồng khai báo Trường + MSSV (U02, B12/A01) làm phương án dự phòng | TV3 |
| R5 | Code do AI sinh có lỗi khó thấy hoặc không ai hiểu | 2 | 3 | Người phụ trách phải giải thích được code khi review; test QT bắt buộc; review chéo theo cặp | TV1 |
| R6 | Lỗ hổng bảo mật (SSRF, lộ danh tính ẩn danh, IDOR) | 2 | 3 | Rà soát bảo mật T-112, PR bảo mật bắt buộc TV1 review, test cho mọi QT | TV1 |
| R7 | Vi phạm Luật Bảo vệ dữ liệu cá nhân | 1 | 3 | Màn hình chấp thuận, xuất/xóa dữ liệu (T-045, T-046), hạn lưu trữ 90 ngày, nhật ký kiểm toán | TV1 |
| R8 | Phụ thuộc chéo làm người này chờ người kia | 2 | 2 | Hợp đồng API đã chốt ở Tab 2, dữ liệu giả cho giao diện, đường găng được review trong ngày | TV1 |
| R9 | Một người vắng dài ngày | 2 | 3 | Review chéo theo cặp, tài liệu trong repo, người review dự phòng nhận lại việc | TV1 |
| R10 | Email lời mời vào Spam hoặc Google OAuth bị giới hạn 100 người dùng ở chế độ Testing | 2 | 3 | Cấu hình transactional email (Resend/SES/Postmark) kèm DNS SPF/DKIM/DMARC (`T-044`); chuyển OAuth Consent Screen sang Production trước khi mở thí điểm (`T-114`) | TV1 |
