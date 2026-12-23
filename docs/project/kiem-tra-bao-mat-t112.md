# T-112 · Rà soát bảo mật trên develop và nhánh tích hợp local

**Trạng thái ngày 17/12/2026** — Hai cảnh báo HIGH ở mục 7 đã được xử lý. Kiểm thử hồi quy và hai lượt audit cục bộ đều đạt trên nhánh T-112 đã ghép với develop. Xem phạm vi và giới hạn ở mục 10.

Mốc đối chiếu: `develop` tại `8ff6bb1` (Merge #245). Phương pháp: đọc mã, chạy test cô lập trên CSDL (schema tạm) và Redis cục bộ của issue, chạy `pnpm audit`. Không thử trên staging, production hay host ngoài. Không dùng tài khoản người thật hoặc dịch vụ Google thật (nhà cung cấp OIDC là bản giả lập trong test).

## Kết luận và phạm vi lượt 1

Trong phạm vi bên dưới, **không phát hiện CRITICAL/HIGH có thể khai thác** ở mã `develop` `8ff6bb1`. Còn 5 phát hiện MEDIUM và 3 LOW (mục 2), và 2 cảnh báo mức high của `pnpm audit` nhưng không có đường tới mã chạy thật (mục 3).

Phạm vi đã kiểm: REST `apps/web` (36 `route.ts`, 36 mục trong `apiEndpoints`), Socket.IO `apps/realtime` (namespace `/` và `/drop`), `packages/core`, truy vấn dùng chung ở `packages/db`, `packages/link-check`, `packages/mailer`, cấu hình Compose.

Các phần ngoài phạm vi lượt 1:
- Mã trên 17 nhánh chưa tích hợp (lượt 2).
- `verifySubmissionLinkWithNode` chưa được gọi từ `apps/web` hay `apps/worker`, nên SSRF mới chứng minh được ở thư viện, chưa ở điểm gọi.
- Môi trường triển khai thật (Cloudflare Tunnel, OpenResty, quyền Postgres/Redis/MinIO, sao lưu).
- Giao diện (XSS): hiện chưa có `dangerouslySetInnerHTML`, nhưng các trang nghiệp vụ còn ít.
- Thử xâm nhập thật và kiểm thử tải.
- Từng ca trong các tệp test được liệt kê ở ma trận mục 4 chỉ được đọc khi có số dòng đi kèm; các tệp còn lại chỉ xác nhận có tồn tại và liên quan.

## 1. Kết quả theo nhóm

| Nhóm | Kết quả | Bằng chứng |
| --- | --- | --- |
| SSRF | Không có đường gọi ra ngoài nào nhận URL từ người dùng ở mã đang chạy. Thư viện kiểm tra liên kết: chỉ HTTPS, cổng 443, cấm userinfo, danh sách tên miền cho phép kiểm lại ở từng bước chuyển hướng (tối đa 3), chặn IP nội bộ, IPv4-mapped, NAT64, 6to4, ULA, chặn cả hop nếu một bản ghi DNS bị cấm, ghim IP vào socket và kiểm lại `remoteAddress`, giới hạn 5 giây và 1 MB, chỉ trả trạng thái (không trả nội dung phản hồi). Đích gọi ra còn lại: hai origin Google OIDC và SMTP theo cấu hình. | `packages/core/src/submission/link-check.ts:243-346,655-880`, `ip-range.ts`, `packages/link-check/src/transport.ts:140-330`; test mới `packages/core/src/submission/ssrf-regression.test.ts` (38 ca, không có ca nào vượt được); `apps/web/lib/auth/oidc-google.test.ts` (ca T-112) |
| IDOR, sở hữu | Mọi route thao tác dữ liệu đều qua `requireSession`, `requireAccess` hoặc `requirePrincipal`; quyền sở hữu nằm trong truy vấn (thành viên đội `leftAt: null`, khóa `(sessionId, userId)`, `drop_participants` còn trong phòng). Ma trận ở mục 4. Người ngoài đội và thành viên đã rời đội nhận 404 ở cả 7 endpoint bài nộp, không để lại phiên bản hay khóa trường. | `apps/web/lib/submissions/handlers.ts:734-810`, `lib/teams/handlers.ts:303-320`, `packages/db/src/drop-room.ts:5-60`; test mới `lib/submissions/submissions-access.integration.test.ts` (2 ca), `lib/auth/guard.integration.test.ts` (ca T-112: thu hồi quyền Chủ trì có hiệu lực ngay ở yêu cầu kế của cùng phiên, trả 404) |
| Lộ danh tính | Dữ liệu phòng (REST và Socket.IO) dựng bằng danh sách trường cho phép qua cùng một hàm `buildDropRoomDetail`/`buildDropRoomState`; truy vấn phòng không đọc `user_id`, họ tên, email, trường. Bí danh chỉ phụ thuộc mảng, hạt giống và khóa phòng. Bí danh có tên mảng mạnh ("Cú Công nghệ") theo thiết kế N03. | `packages/core/src/drop/room-view.ts`, `packages/db/src/drop-room.ts:40-100`, `apps/realtime/src/drop/namespace.ts:120-160`; `packages/core/src/drop/privacy.test.ts` (chỉ chứng minh hàm cấp bí danh, chưa chứng minh cả phản hồi) |
| Bí mật, cấu hình | `git ls-files` chỉ có `.env.example`; quét mẫu `password/secret/token = "..."` chỉ ra tệp test. Compose cục bộ chỉ mở cổng trên 127.0.0.1; staging không mở cổng và dừng nếu thiếu `GOOGLE_*`, `OTP_HMAC_SECRET`, `WEB_ORIGIN`. Đăng nhập giả lập: chỉ khi `WEB_ORIGIN` là localhost, ở production còn cần `DEV_LOGIN_ENABLED=true`, mỗi request phải là request cục bộ không qua proxy, kiểm `Origin`. | `docker-compose.yml`, `docker-compose.staging.yml:44-60`, `apps/web/lib/auth/config.ts:41-52`, `lib/auth/dev-login.ts:58-95` |
| Log | Lỗi 5xx ghi nguyên thông điệp, stack, nguyên nhân (M-2). Các log khác chỉ ghi mã lỗi, `userId`, `correlationId`; mã mời, IP, OTP không được ghi. | `apps/web/lib/api/route.ts:158-190` |
| Giới hạn tần suất | Có: bắt đầu OIDC theo IP, nhập mã mời (10 sai/giờ/tài khoản, 30/IP), OTP email trường (1/60 giây và 5/giờ theo tài khoản và theo email), tin nhắn phòng (1/giây). Hai bộ giới hạn dùng chung Redis cùng đếm một hạn mức (test T-112). Khoảng trống: M-3, M-4. | `lib/security/rate-limit.ts:24-60`, `lib/teams/invite-rate-limit.ts`, `lib/auth/school-email-otp.ts:91-150`, `lib/security/rate-limit.integration.test.ts` |
| OIDC, returnTo | Authorization Code + PKCE S256 + state + nonce; cookie giao dịch ký HMAC (HttpOnly, SameSite=Lax, 10 phút); bắt buộc `email_verified`; danh tính theo `sub`. `returnTo` chỉ nhận đường dẫn nội bộ (chặn `//`, `\`, ký tự điều khiển, `/.//`) và loại `/api/v1/auth/oidc/`. Cookie phiên HttpOnly, Lax, Secure khi HTTPS; thao tác đổi dữ liệu cần `X-CSRF-Token`. | `packages/core/src/api/return-to.ts`, `lib/auth/oidc-google.ts:50-110`, `lib/auth/oidc-transaction.ts`, `lib/auth/guard.ts:48-72` |
| Header | HSTS 2 năm, nosniff, Referrer-Policy, `X-Frame-Options: DENY`, COOP, Permissions-Policy; CSP trang (L-1) và `default-src 'none'` cho API; Swagger UI ghim phiên bản và SRI. Socket.IO kiểm `Origin` khi bắt tay (chống CSWSH). | `lib/security/headers.ts`, `app/api/docs/route.ts:10-40`, `apps/realtime/src/session-auth.ts:60-68` |
| Dependency | Mục 3. | `pnpm audit` |

## 2. Phát hiện còn mở ở lượt 1

Không có CRITICAL/HIGH. Chưa sửa mục nào vì đều MEDIUM/LOW, nằm ở tệp dùng chung hoặc cần quyết định.

| Mã | Mức | Phát hiện | Kịch bản | Khắc phục đề nghị |
| --- | --- | --- | --- | --- |
| M-1 | MEDIUM | Thân request không có giới hạn kích thước và được đọc trước khi xác thực: `readJsonBody` gọi `request.text()` rồi `JSON.parse` (`apps/web/lib/api/route.ts:120-133`, gọi từ `parseInput` trước handler). Tự lưu bài nộp cho phép 100 trường x 20.000 ký tự nên trần không thể quá thấp. | Người chưa đăng nhập POST thân hàng chục MB vào `/api/v1/teams/join` làm tốn bộ nhớ và CPU. Cloudflare Tunnel chặn ở 100 MB, nên không vô hạn nhưng vẫn lớn. Chưa chạy thử. | Đọc theo luồng với trần (ví dụ 3 MiB), kiểm `Content-Length` trước. Cần sửa `route.ts` dùng chung: chờ Phú đồng ý. |
| M-2 | MEDIUM | Log 5xx ghi nguyên `message`, `stack`, `cause` (`route.ts:158-190`). Worker và Realtime ghi nguyên đối tượng lỗi (`apps/worker/src/logger.ts:9`, `apps/realtime/src/server.ts:173-241`). Lỗi Prisma và SMTP có thể chứa giá trị đầu vào. | Dịch vụ gom log lưu email trường, nội dung hồ sơ hoặc tin nhắn ẩn danh. Chưa chứng minh bằng test vì phụ thuộc nội dung lỗi của thư viện. | T-082: chỉ ghi trường cho phép (tên lỗi, mã, `correlationId`). Kiểm lại sau khi tích hợp T-082. |
| M-3 | MEDIUM | Thao tác ghi của thành viên đội không có giới hạn tần suất, mỗi lần tự lưu tạo một dòng `submission_versions` tới 2 MB và không có trần số phiên bản (`lib/submissions/handlers.ts:322-360`). | Thành viên đội (hoặc phiên bị đánh cắp) tự lưu liên tục làm đầy CSDL. | Giới hạn theo người dùng cho API-29 và API-33 (dùng `createRedisRateLimiter`), trần số phiên bản hoặc gộp bản tự lưu. Cần quyết định nghiệp vụ. |
| M-4 | MEDIUM | Fail-open khi Redis lỗi ở giới hạn nhập mã mời và giới hạn IP (`lib/teams/handlers.ts:802-822`, `lib/security/rate-limit.ts:89-110`, ADR-28). Mã mời chỉ 6 ký tự Crockford (khoảng 1,07 tỷ giá trị). Các endpoint đọc công khai (`/competitions`, `/drop-sessions`, có tìm kiếm `contains`) và `join-link` (token 128 bit, không vét cạn được) không có giới hạn. | Khi Redis mất, người đã đăng nhập thử mã mời không bị chặn. Cần sự cố Redis kéo dài. | Chấp nhận có điều kiện (ADR-28), cảnh báo khi Redis lỗi, thêm giới hạn IP cho đọc công khai nếu có tải bất thường. |
| M-5 | MEDIUM | `OTP_HMAC_SECRET` không bắt buộc ở tầng ứng dụng: thiếu thì OTP 6 số được băm SHA-256 thường (`lib/auth/school-email-otp.ts:36-47`, `lib/me/deps.ts:17`). Chỉ Compose staging bắt buộc. | Lộ dữ liệu Redis trong 10 phút hiệu lực cho phép dò ngược 10^6 mã. | Ở `NODE_ENV=production` dừng khởi động nếu thiếu (như `CLIENT_IP_SOURCE`). |
| L-1 | LOW | CSP của trang dùng `script-src 'unsafe-inline'` (`lib/security/headers.ts:25`, ADR-28). | Nếu sau này có XSS thì CSP không chặn script nội tuyến. | Chuyển sang nonce khi chấp nhận trang render động. |
| L-2 | LOW | Lộ việc email trường đã có tài khoản: `SCHOOL_EMAIL_TAKEN` (`lib/me/handlers.ts:146-152`). | Người đã đăng nhập dò email trường; bị giới hạn OTP chặn một phần. | Chấp nhận hoặc trả cùng một thông báo. |
| L-3 | LOW | Mã mời lưu dạng rõ trong `teams.invite_code`; token liên kết lưu băm. | Người đọc được CSDL thấy mã còn hạn. | Chấp nhận (Trưởng nhóm cần xem lại mã, T-021). |

## 3. Dependency

Lệnh: `pnpm audit` và `pnpm audit --prod`, ngày 16/12/2026, từ gốc worktree. Kết quả thật: 2 lỗ hổng mức high; với `--prod` còn 1 (`effect`).

| Gói | Advisory | Phiên bản | Đường vào | Đánh giá |
| --- | --- | --- | --- | --- |
| `effect` | GHSA-7589-6fvf-x4pw (ReDoS `Schema.TemplateLiteral`) | 3.20.0, vá từ 3.22.1 | `@prisma/client > prisma > @prisma/config > effect` | Phụ thuộc của CLI và cấu hình Prisma, không xử lý dữ liệu HTTP; không thấy đường khai thác từ bên ngoài. Phú quyết: chờ Prisma nâng hoặc dùng `pnpm.overrides`. |
| `ws` | GHSA-37g9-w4hg-h9qr (DoS bộ nhớ vì pong tự động) | 8.21.3, vá từ 8.23.0 | `apps/realtime` devDependencies `socket.io-client > engine.io-client > ws` | Chỉ ở client dùng trong test. Máy chủ Realtime dùng `ws` 8.23.1 (`pnpm why ws`), đã vá. |

## 4. Ma trận route, guard, sở hữu

Ký hiệu: S = `requireSession` (401, CSRF với thao tác đổi dữ liệu, 403 `ACCOUNT_SUSPENDED`); ADMIN = `requireAdminSession`; P = `requirePrincipal` + `assertAccess`.

| Endpoint | Guard | Điều kiện sở hữu | Test từ chối liên quan |
| --- | --- | --- | --- |
| GET health live/ready, openapi.json, `/api/docs`, route bắt mọi `/api/*` | công khai | không có dữ liệu người dùng | `lib/health/handlers.test.ts` |
| GET OIDC start, callback | công khai, cookie giao dịch ký | state, nonce, PKCE | `lib/auth/handlers.test.ts`, `oidc-google.test.ts` |
| GET/POST dev-login | cấu hình + request cục bộ | không | `dev-login.test.ts`, `dev-login.integration.test.ts` |
| POST consents, GET session, POST logout | S (session, logout chấp nhận phiên hạn chế) | chỉ dữ liệu của người gọi | `auth.integration.test.ts` |
| GET universities; POST student-identity, school-email request/verify | S | chỉ người gọi; OTP theo `userId` | `me/handlers.test.ts`, `school-email.integration.test.ts` |
| GET/POST/PATCH admin/email-domains | ADMIN | quyền hệ thống | `admin/email-domains/handlers.test.ts:262,306,329` (401, CSRF, bị khóa) |
| GET competitions | công khai (phiên tùy chọn) | chỉ trạng thái công khai | `competitions-portal.integration.test.ts` |
| POST teams | S, STUDENT | một đội đang hoạt động mỗi cuộc thi | `teams.integration.test.ts` |
| GET teams/{teamId} | S | thành viên `leftAt: null`; mã mời chỉ Trưởng nhóm | `teams.integration.test.ts:730` |
| POST teams/{teamId}/invite-code | S | Trưởng nhóm (403), người ngoài 404 | `teams.integration.test.ts:744-886` |
| POST teams/join, join-link | S, STUDENT đã khai trường | mã hoặc token khớp, còn hạn; giới hạn mã sai | `join.integration.test.ts` |
| GET/POST teams/{teamId}/rounds/{roundId}/submission | S | thành viên đội; đội và vòng cùng cuộc thi | `submissions.integration.test.ts:276`; mới `submissions-access.integration.test.ts` |
| PATCH draft; POST/DELETE field-locks; GET versions; POST versions/{n}/restore | S | thành viên đội của bài nộp (`leftAt: null`) | `submissions.integration.test.ts:726,1040`; mới: người ngoài và người đã rời ở cả 7 endpoint |
| GET drop-sessions | công khai (phiên tùy chọn) | `prompt` và đăng ký của mình chỉ khi đăng nhập | `registration.integration.test.ts` |
| POST/PATCH/DELETE/GET drop-sessions/{id}/registrations[/me] | S, STUDENT, đồng ý CHAT_HISTORY | khóa `(sessionId, userId)`; đăng ký đội cần Trưởng nhóm | `registration.integration.test.ts:552,793` |
| POST organizer/competitions/{id}/drop-sessions | P: ADMIN hoặc LEAD/COLLABORATOR của đơn vị chủ quản | `organizerUnitId` đọc từ CSDL; DRAFT trả 404 | `trial.integration.test.ts:90,119` |
| GET drop-rooms/{roomId} | S | `drop_participants` còn trong phòng | `room.integration.test.ts:209` |
| Socket.IO: join_room, sync_time, send_message, pin_message | cookie phiên khi bắt tay, `Origin`, kiểm lại phiên mỗi sự kiện | `findMembership(roomId, userId)`; ghim chỉ tin cùng phòng chưa bị ẩn | `realtime.integration.test.ts`, `drop/room.integration.test.ts`, `drop/namespace.test.ts` |

## 5. Chạy lại

```bash
pnpm audit
pnpm --filter @ud-nexus/core test
pnpm --filter @ud-nexus/web test
pnpm --filter @ud-nexus/web test:integration -- guard rate-limit submissions-access
pnpm --filter @ud-nexus/realtime test:integration
```

## 6. Điều kiện còn mở sau lượt 1

- Giữ T-112 mở: kết quả chỉ phủ `develop`. Lượt 2 rà diff 17 nhánh theo `T-112-checklist.md`.
- Kiểm lại M-2 sau khi tích hợp T-082; kiểm phản hồi và sự kiện thực tế của phòng thảo luận và Bảng tin sau khi tích hợp.
- Khi nối `verifySubmissionLinkWithNode` vào web (T-058) và worker (T-088): kiểm đích cho phép, chỉ lưu trạng thái, không lưu nội dung.
- Quyền Chủ trì bị thu hồi giữa hai yêu cầu mới có ca tuần tự, chưa có ca đồng thời.

## 7. Lượt 2 trên nhánh tích hợp local, 16/12/2026

Ma trận bổ sung cho mục 4. S và P giữ nguyên nghĩa. Các đường dẫn trong phần này trỏ tới cây tích hợp, vì từng PR có thể chưa chứa mã của PR khác.

| Nghiệp vụ | Kiểm tra quyền và phạm vi dữ liệu | Nơi đối chiếu |
| --- | --- | --- |
| API-73..75 | S. Danh sách và đánh dấu đã đọc lọc theo người gọi và kênh IN_APP. Tùy chọn nhận thông báo gắn với người gọi. | `apps/web/lib/notifications/handlers.ts` |
| API-89..91, 104 | P. Tra đơn vị từ cuộc thi hoặc vòng. Kiểm vai trò của đơn vị trước khi đọc danh sách đội, nhắc hạn, gia hạn hoặc công bố. Kiểm quyền trước khi trả lại phản hồi lưu theo khóa. | `lib/organizer/teams.ts`, `lib/rounds/extension.ts`, `lib/results/publish-handler.ts` |
| API-19 | Công khai. Lọc cuộc thi công khai, vòng cùng cuộc thi đã công bố, dòng PUBLISHED và AWARDED/ADVANCED. Chỉ lấy liên kết PUBLIC_OK. Không đưa điểm và nhận xét riêng vào phản hồi. | `lib/results/public-handler.ts` |
| API-51, 52 | S. Kết quả theo thành viên phòng. Chỉ đọc tên thật khi lập đội hoặc nhận ứng viên thành công và người xem vẫn thuộc đội. Thẻ tổng kết lọc theo người gọi. | `packages/db/src/drop-choice.ts`, `lib/drop/choice-handlers.ts` |
| API-11, 53..55 | S, sinh viên. Thẻ theo chủ sở hữu. Kiểm quyền của một trong hai bên trước khi đọc, gửi và đóng kênh. Điểm ghim chỉ trả bí danh và nội dung. | `lib/saved-connections/handlers.ts`, `packages/db/src/saved-connection.ts` |
| API-20, 56..60 | Khách xem trích đoạn bài VISIBLE. S, sinh viên cho phần còn lại. Đăng và bình luận dùng bí danh theo bài, gỡ bài lọc cả mã tác giả. | `lib/feed/handlers.ts`, `packages/core/src/feed/feed.ts` |
| API-61..65 | S, sinh viên. Xác định hai bên bằng bài và bình luận còn hiển thị. Tra kênh theo người đăng hoặc người bình luận. Trả bí danh đối phương và lựa chọn của chính mình. | `lib/feed/connections-handlers.ts`, `packages/db/src/feed-channel-store.ts` |
| Socket.IO chỉnh sửa | Kiểm phiên khi nhận sự kiện, kiểm thành viên đội khi vào phòng bài nộp. Tách người đã rời đội khỏi phòng trước khi phát bản nháp. | `apps/realtime/src/editor/namespace.ts` |
| Socket.IO kết nối | Kiểm phiên và lược đồ sự kiện. Adapter SAVED và FEED tra quyền theo kênh và người gọi. Phát tin bằng bí danh, không gửi mã tài khoản. | `apps/realtime/src/connections/`, `packages/core/src/connections/saved.ts`, `packages/core/src/feed/connection-send.ts` |

### Phạm vi còn mở

- M-2 giảm ở Web và Realtime nhờ T-082. Web chỉ đưa lỗi đã tóm tắt vào dòng JSON. Realtime dùng `createJsonLogger`. Worker vẫn chuyển đối tượng lỗi tới `console.error` ở `apps/worker/src/logger.ts`. Cần dùng cùng cơ chế lọc trước khi gom log. Chưa xác minh cấu hình khóa HMAC ở staging.
- M-1, M-3, M-4, M-5 và L-1..3 vẫn cần quyết định theo mục 2. Bảng tin giới hạn 10 bài/ngày, yêu cầu kết nối tạm đặt 20/giờ. Chống gửi lặp theo `clientMsgId` không giới hạn số tin khác nhau. Cần chốt hạn mức cho bình luận, tin nhắn SAVED/FEED và bảo đảm HTTP cùng Socket.IO dùng chung bộ đếm.
- T-040 có kiểm tra đường dẫn chuyển hướng. T-078 lấy dữ liệu riêng ở trình duyệt. T-184 và T-078 chưa đủ API thật từ T-064 và T-066 để kết luận về quyền xem dữ liệu riêng. Kiểm lại khi hai backend được ghép.
- Sao lưu T-113 có mã hóa và phân quyền tệp khi tạo. Việc giữ khóa, quyền của dịch vụ trên máy triển khai và quy trình khôi phục trên máy đó cần kiểm riêng. T-087 là đo tải, không thay thế kiểm tra quyền.

### Bằng chứng và giới hạn của lượt 2

Đối chiếu với `8ff6bb1`. Chạy hồi quy từ cây tích hợp `9421743` và trên nhánh #112 tại `fad0694`. Trong lượt chạy ở cây tích hợp, bộ điều phối có cập nhật hai tệp khởi động Realtime và Worker ở `c77712b`. Hai bộ test bên dưới chỉ chạy Core và Web.

| Lệnh | Kết quả |
| --- | --- |
| `pnpm --filter @ud-nexus/core test ssrf-regression privacy` | Cả hai cây đều đạt 39/39, không bỏ qua |
| `pnpm --filter @ud-nexus/web test:integration guard rate-limit submissions-access` | Cả hai cây đều đạt 20/20, không bỏ qua. Có cảnh báo tương thích về truy vấn đồng thời của pg |
| `pnpm audit` tại cây tích hợp | Mã thoát 1, hai HIGH ở effect và ws như mục 3 |
| `pnpm audit --prod` tại cây tích hợp | Mã thoát 1, một HIGH ở effect qua Prisma |

Cây `9421743` đã ghép 17 nhánh nhưng chưa có đủ thay đổi cuối của T-056, T-100 và T-104. Các dòng về ba phần này trong ma trận còn dựa trên mã ở worktree riêng. Đã đối chiếu chỗ loại thành viên cũ trước khi phát sự kiện, tách operationId cho GET và POST của API-54, khóa theo người gửi và kiểm lại trạng thái hiển thị cho API-61. Cần kiểm lại các test của từng adapter, editor và OpenAPI khi tích hợp đủ các thay đổi này.

Đã xem phần thay đổi ở `route.ts`, `guard.ts`, `server.ts`, cấu hình Compose và các migration. Ở mốc kiểm tra, các lệnh fetch mới trong giao diện dùng đường dẫn API nội bộ. Chưa thấy thay đổi ở CSP, xử lý cookie khi bắt tay, hoặc lệnh SQL thô dạng Unsafe mới trong phần TypeScript đối chiếu. Phạm vi này không bao gồm thử xâm nhập, kiểm hạ tầng triển khai hoặc chứng nhận ứng dụng an toàn.

Chưa thấy dấu hiệu mới ở mức CRITICAL/HIGH trong phần mã ứng dụng đã đọc. Hai cảnh báo HIGH ở mục 3 vẫn hiện diện. Đề nghị giữ #112 mở để xử lý phiên bản phụ thuộc và chạy lại cả hai lệnh audit.

## 8. Kiểm tra lại sau khi cập nhật phụ thuộc

Ngày 16/12/2026, T-112 dùng overrides cho effect 3.22.1 và ws 8.23.1. Bỏ từng override khi phụ thuộc trực tiếp chọn được bản đã vá và hai lệnh audit vẫn sạch.

| Kiểm tra đã ghi nhận trên nhánh T-112 | Kết quả |
| --- | --- |
| `pnpm install --frozen-lockfile --prefer-offline` | Đạt |
| `pnpm audit` và `pnpm audit --prod` | Cả hai thoát 0 |
| `pnpm --filter @ud-nexus/db db:generate` và `db:validate` | Đạt |
| `pnpm --filter @ud-nexus/realtime test:integration` | 78/78 đạt |

Trước bản vá, nhánh tích hợp đã nhận T-056, T-100 và T-104 ở `41a8701`, sau đó định dạng namespace ở `9a94b3c`. Realtime đạt 114/114, Web đạt 390 kiểm thử đơn vị và 307 tích hợp. Worker đạt 11 ca hàng đợi và 97 ca CSDL. Các giới hạn T-064 và T-066 tại mục 7 vẫn cần theo dõi. Chạy lại audit và kiểm thử trên bản tích hợp cuối trước khi đóng issue. Bản sửa logger Worker thuộc T-082 và phần loại ID khỏi log gửi thư thuộc T-044.

## 9. Lượt 3: xử lý phát hiện MEDIUM và LOW, 16/12/2026

Theo `docs/project/09-ke-hoach-hoan-thien-17-issue.md`, dùng đề xuất ở mục 2 làm mặc định. Trạng thái từng phát hiện:

| Mã | Xử lý | Nơi sửa hoặc lý do |
| --- | --- | --- |
| M-1 | Đã sửa. Đọc thân theo luồng với trần byte khai báo trên `Endpoint.maxBodyBytes` (mặc định 256 KiB, API-29 đọc tối đa 13 MiB và đếm byte thực tế. Khi giữ khóa hồ sơ, chỉ cho phép vượt 4 MiB nếu bản hiện hành trên 500.000 ký tự và bản gửi lên giảm tổng ký tự). API-29 và API-33 xác thực phiên (kiểm lại ở handler sau khi đọc thân) và đếm hạn mức qua `beforeBody` trước khi đọc thân. | `apps/web/lib/api/endpoint.ts`, `apps/web/lib/api/route.ts`, `apps/web/lib/submissions/preflight.ts` |
| M-2 | Đã sửa ở T-082 (#82): Worker, Realtime và các log viết tay của Web dùng chung `diagnosticJson`, chỉ ghi tên và mã lỗi. ID nghiệp vụ chỉ ghi dạng HMAC theo `LOG_HMAC_KEY`. | Nhánh `chore/82-add-structured-correlation-logging`. Kiểm lại trên bản tích hợp. |
| M-3 | Đã sửa. Hạn mức theo tài khoản: tự lưu 30 lần/phút (API-29), khôi phục 10 lần/phút (API-33). Mỗi bài nộp chỉ giữ 200 bản AUTOSAVE mới nhất (xóa bản cũ hơn trong cùng giao dịch, Phú quyết định 16/12/2026); MANUAL (tối đa 200 bản) và LOCAL_RECOVERY (tối đa 50 bản) không bao giờ bị xóa nhưng trả `409 VERSION_LIMIT_REACHED` khi cần tạo thêm bản cùng loại. T-074 phải giữ bản cục bộ, hiển thị hướng dẫn và không báo đã lưu bản khôi phục. | `RATE_LIMIT_RULES.submissionDraft`, `submissionRestore`, `AUTOSAVE_VERSION_CAP`, `MANUAL_VERSION_CAP`, `LOCAL_RECOVERY_VERSION_CAP` trong `lib/submissions/handlers.ts` |
| M-4 | Chấp nhận có điều kiện theo ADR-28. Redis lỗi thì cho request đi qua và ghi log mức error với thông điệp cố định, đủ để đặt cảnh báo. `/api/health/ready` báo `redis` lỗi. Chỉ thêm giới hạn IP cho các endpoint đọc công khai khi đo được tải bất thường. | `lib/security/rate-limit.ts`, `lib/teams/handlers.ts`, `lib/health/handlers.ts` |
| M-5 | Đã sửa. Production thiếu `OTP_HMAC_SECRET` hoặc khóa ngắn hơn 32 ký tự thì Web dừng khởi động và `hashSchoolEmailOtp` từ chối băm (fail-closed); `docker-compose.yml` đặt khóa mẫu riêng cho cục bộ để không crash-loop khi phát triển. | `apps/web/instrumentation.ts`, `apps/web/lib/auth/school-email-otp.ts`, `docker-compose.yml` |
| L-1 | Chấp nhận theo ADR-28 (a). Khi có client Socket.IO ở origin khác origin Web, phải thêm origin đó vào `connect-src`, nếu không trình duyệt chặn kết nối. Kiểm lại khi ghép giao diện của #56, #100 và #104. | `lib/security/headers.ts` |
| L-2 | Chấp nhận. Chỉ người đã đăng nhập mới gọi được, và đã có giới hạn OTP 1/60 giây, 5/giờ theo tài khoản và theo email. | `lib/me/handlers.ts` |
| L-3 | Chấp nhận. Trưởng nhóm cần xem lại mã (T-021), token liên kết vẫn lưu băm. | — |

Hạn mức bình luận và tin nhắn của #103, #104 đang được hoàn thiện trên nhánh của từng issue. Kiểm lại bộ đếm chung giữa HTTP và Socket.IO trên bản tích hợp.

| Kiểm tra trên nhánh T-112 | Kết quả |
| --- | --- |
| `pnpm --filter @ud-nexus/web test` | 289/289 đạt |
| `pnpm --filter @ud-nexus/web test:integration` | 185/185 đạt, gồm ca trần 200 bản AUTOSAVE |
| `pnpm --filter @ud-nexus/core test` | 850/850 đạt |
| `pnpm lint`, `pnpm typecheck`, `pnpm --filter @ud-nexus/web build` | Đạt |
| `pnpm audit`, `pnpm audit --prod` | Cả hai không báo lỗ hổng đã biết |

## 10. Kiểm tra hồi quy ngày 17/12/2026

Đã ghép nhánh T-112 tại `71d5727` với `develop` tại `13d1d14` trên máy kiểm thử. Các kết quả trước mục này là mốc lịch sử. Không còn cảnh báo CRITICAL hoặc HIGH đã biết trong phạm vi kiểm tra lại.

| Kiểm tra | Kết quả |
| --- | --- |
| `pnpm audit` và `pnpm audit --prod` | Cả hai trả mã 0, không báo lỗ hổng đã biết |
| `pnpm --filter @ud-nexus/core test` | 1.039/1.039 ca đạt |
| `pnpm --filter @ud-nexus/web test` | 567/567 ca đạt |
| `pnpm --filter @ud-nexus/web test:integration lib/submissions lib/security lib/auth/guard` | 44/44 ca đạt với PostgreSQL và Redis riêng |

Đã kiểm lại bốn phản hồi review của PR #284. Handler kiểm tra lại phiên sau khi đọc thân yêu cầu. Với hồ sơ cũ vượt 500.000 ký tự, bản lưu trên 4 MiB chỉ được chấp nhận khi tổng ký tự giảm và thân yêu cầu không vượt 13 MiB. Tại ngưỡng 50 bản LOCAL_RECOVERY hoặc 200 bản MANUAL, yêu cầu tạo thêm bản cùng loại trả `409 VERSION_LIMIT_REACHED` và giữ nguyên lịch sử.

Đối chiếu riêng với T-104 tại `75f6626` ghép cùng mốc develop. Web đạt 35 ca tích hợp Bảng tin, Realtime đạt 16 ca kết nối và Worker đạt 7 ca xử lý nền. Các ca này kiểm tra hạn mức bình luận, bộ đếm tin nhắn dùng chung giữa API-65 và WS-14, quyền đọc khi kênh chưa từng mở và giới hạn 72 giờ.

Phạm vi còn lại gồm CI sau khi đẩy thay đổi, cấu hình CSP theo origin thật trên staging và các luồng chưa tích hợp. Kết quả cục bộ chỉ xác nhận các ca đã chạy.

## 11. Rà lại sau Milestone 2 (T-091), 23/12/2026

`pnpm audit` báo hai cảnh báo HIGH và một MEDIUM mới công bố, đều ở gói gián tiếp và không có đường tới từ mã của nhóm.

| Gói | Đường vào | Mức | Xử lý |
| --- | --- | --- | --- |
| `unzipper` ≤ 0.12.4 | `exceljs` (ứng dụng chỉ ghi tệp, không giải nén) | HIGH | Override 0.12.5; `exceljs` là gói ngoài khi build web |
| `mysql2` ≤ 3.24.6 | `prisma` (dự án dùng PostgreSQL) | HIGH | Override 3.27.0 |
| `uuid` < 11.1.1 | `exceljs` | MEDIUM | Override 11.1.1 |

Sau khi vá, `pnpm audit` không còn cảnh báo nào. Đối chiếu lại mục 9 với mã hiện tại: M-1, M-2, M-3 và M-5 vẫn được sửa, M-4 và các mục LOW giữ quyết định cũ.
