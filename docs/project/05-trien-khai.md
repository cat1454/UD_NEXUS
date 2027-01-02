# 05 · Triển khai và vận hành

## Các môi trường

| Môi trường | Mục đích | Cách chạy | Dữ liệu | Đăng nhập |
|---|---|---|---|---|
| **Máy cá nhân (Local Dev)** | Phát triển & test hằng ngày (mỗi người độc lập, không dùng chung DB local) | `docker compose up` (Postgres, Redis, MinIO, Mailpit cục bộ) | Seed ĐHĐN mẫu | Đăng nhập giả lập; OAuth Google client local nếu cần thử thật |
| **CI** | Kiểm tra mọi PR | GitHub Actions, PostgreSQL, Redis và Mailpit dạng service container | Tạo mới mỗi lần chạy | Đăng nhập giả lập |
| **Staging** | Tích hợp nhóm, review cuối tuần, kiểm thử tải, BTC dùng thử | **Máy chủ Ubuntu 24.04 tự dựng** (TV1 thiết lập, `T-048`), tự triển khai khi merge vào `develop` | Dữ liệu mẫu, xóa được | OAuth Google riêng cho staging |
| **Production** | Nghiệm thu 09/01/2027 và vận hành cuộc thi thật ĐHĐN | **Máy chủ / VM ĐHĐN** sau proxy của ĐHĐN, tên miền `https://nexus.udn.vn` (`T-114`), triển khai thủ công từ tag trên `main` | Dữ liệu thật, sao lưu mã hóa ngoài VM | OAuth Google ở trạng thái **Production** (đã publish, không giới hạn 100 test users) |

Biến môi trường mẫu nằm trong `.env.example`. Bí mật của staging và production lưu trong **GitHub Actions Secrets** (theo từng environment), không bao giờ commit vào repo.

## OAuth Google, tên miền staging và bí mật môi trường (`T-190`)

Do TV1 quản lý. Ai cần thêm test user hoặc lấy client local thì nhắn TV1.

**Google Cloud.** Project `ud-nexus-dev` dùng chung cho máy cá nhân và staging, màn hình đồng ý ở chế độ **Testing** (External; Data Access khai 3 scope không nhạy cảm `openid`, `userinfo.email`, `userinfo.profile` nên không phải chờ Google xác minh; tối đa 100 test user gồm 5 thành viên và tài khoản test). Production sẽ có project riêng, publish ở `T-114`, vì trạng thái publish tính theo project.

| OAuth client (Web application) | Authorized JavaScript origin | Authorized redirect URI | Bí mật đặt ở |
|---|---|---|---|
| `UD_NEXUS local` | `http://localhost:3000` | `http://localhost:3000/api/v1/auth/oidc/google/callback` | `.env` của từng người (không commit) |
| `UD_NEXUS staging` | `https://staging.danangtoiiu.live` | `https://staging.danangtoiiu.live/api/v1/auth/oidc/google/callback` | GitHub Environment `staging` |

Redirect URI theo API-02 (`/api/v1/auth/oidc/{provider}/callback`). Đổi đường dẫn này thì phải sửa cả hai client. Google chỉ hiện client secret mới **một lần** khi tạo; lưu ngay vào trình quản lý mật khẩu. Lộ secret thì tạo secret mới trong client, cập nhật nơi lưu rồi xóa secret cũ.

**Cloudflare.** Tên miền `danangtoiiu.live` dùng nameserver Cloudflare (gói Free). Staging chỉ cần một hostname `staging.danangtoiiu.live`: Web và Realtime chung origin, Realtime đi qua đường `/socket.io/`. Tunnel `ud-nexus-staging` đã tạo (token ở bảng dưới); một Public hostname trỏ `staging.danangtoiiu.live` vào `http://nginx:80` (để `nginx` chia `/socket.io/` sang Realtime và phần còn lại sang Web) được cấu hình khi dựng máy Ubuntu (mục [Dựng máy Staging và tự triển khai](#dựng-máy-staging-và-tự-triển-khai-t-048)).

**GitHub Environment `staging`** (chỉ nhánh `develop` được triển khai):

| Tên | Loại | Nội dung |
|---|---|---|
| `GOOGLE_CLIENT_ID` | Secret | Client ID của `UD_NEXUS staging` |
| `GOOGLE_CLIENT_SECRET` | Secret | Client secret của `UD_NEXUS staging` |
| `CLOUDFLARE_TUNNEL_TOKEN` | Secret | Token chạy `cloudflared` cho tunnel `ud-nexus-staging` |
| `POSTGRES_PASSWORD` | Secret | Mật khẩu PostgreSQL của staging, sinh ngẫu nhiên một lần bằng `openssl rand -hex 32` (không dùng `-base64`: ký tự `/ + =` làm hỏng `DATABASE_URL`), không đổi sau lần triển khai đầu (`T-048`) |
| `MINIO_ROOT_PASSWORD` | Secret | Mật khẩu gốc MinIO của staging, sinh như trên (`openssl rand -hex 32`), ít nhất 8 ký tự (`T-048`) |
| `OTP_HMAC_SECRET` | Secret | Khóa bí mật HMAC-SHA256 băm mã OTP 6 số xác minh email trường trên Redis, sinh ngẫu nhiên bằng `openssl rand -hex 32` (`T-020`) |
| `LOG_HMAC_KEY` | Secret (tùy chọn) | Khóa HMAC-SHA256 ẩn danh hóa định danh người dùng và ID tham chiếu (phiên, phòng, job, Outbox) trong log của Web, Realtime và Worker, ít nhất 32 ký tự, sinh bằng `openssl rand -hex 32`. Để trống thì log không ghi định danh (`T-082`) |
| `WEB_ORIGIN` | Variable | `https://staging.danangtoiiu.live` |
| `SEED_DEMO_ACCOUNTS` | Variable | Không bắt buộc. Để trống hoặc `false`: staging chỉ có danh mục trường và tên miền (`T-048`) |

Kiểm tra nhanh một client mà không cần code: mở `https://accounts.google.com/o/oauth2/v2/auth?response_type=code&scope=openid%20email%20profile&client_id=<CLIENT_ID>&redirect_uri=<REDIRECT_URI>`. Redirect URI đúng thì Google chuyển sang trang đăng nhập; sai thì báo `redirect_uri_mismatch`; tài khoản không có trong danh sách test user thì bị chặn.

## Hạ tầng triển khai

Hệ thống có 3 tiến trình chạy liên tục (Web, Realtime với WebSocket, Worker với hàng đợi), nên **không dùng hosting serverless** kiểu Vercel mà đóng gói 100% bằng **Docker Compose** để chuyển môi trường nhanh, không phụ thuộc cloud bên thứ ba:

- **Staging — Máy chủ Ubuntu tự dựng (TV1 · Tech Lead: tên miền, OAuth và bí mật môi trường chuẩn bị ở Tuần 1 (`T-190`), dựng máy chủ và tự triển khai ở Tuần 2 (`T-048`)):**
  - Phần cứng: laptop/máy chủ Ubuntu 24.04 LTS (**4 nhân / 8 luồng, 8 GB RAM + 4 GB Swap, SSD 240 GB, cắm cáp mạng LAN**).
  - Tinh chỉnh chạy 24/7: tắt GUI (`multi-user.target`) để giải phóng RAM, tắt sleep khi gập nắp (`HandleLidSwitch=ignore`), bật chế độ bảo vệ pin BIOS (*Primarily AC Use*).
  - Truy cập & bảo mật: đưa Staging ra HTTPS + WebSocket qua **Cloudflare Tunnel (`cloudflared`)** (không mở port router, không cần IP tĩnh); SSH quản trị từ xa qua **Tailscale**.
  - Reverse proxy: sau `cloudflared` là **nginx (OpenResty)** chia `/socket.io/` vào Realtime và mọi đường còn lại vào Web (`docker/nginx/staging.conf`), giữ giống [cấu hình gửi Trung tâm CNTT ĐHĐN](#cấu-hình-proxy-gửi-trung-tâm-cntt-đhđn) để chạy thử WebSocket, giới hạn tải lên 25 MB và thời gian chờ trước khi lên production. Khác production ở chỗ Cloudflare vẫn đứng trước (chấm dứt TLS, gói Free giới hạn 100 MB mỗi request và cắt kết nối im lặng sau 100 giây), và `proxy_pass` phân giải tên service Docker theo từng request vì container được tạo lại mỗi lần triển khai.
- **Production — Máy chủ / VM của ĐHĐN (TV1 điều phối tiếp nhận & triển khai, `T-114`):**
  - Chạy đúng cùng bộ Docker Compose (`web`, `realtime`, `worker`, `postgres`, `redis`, `minio`) trên **VM Ubuntu 24.04 LTS do Trung tâm CNTT ĐHĐN cấp** (tối thiểu **4 vCPU, 8 GB RAM, ≥ 100 GB SSD**), tách độc lập hoàn toàn với Staging.
  - Tên miền và lối vào: ĐHĐN đã cấp **`nexus.udn.vn`**. Các trang `*.udn.vn` đang chạy (`www`, `lms`, `tvts`) mỗi trang một IP nhưng đều đứng sau một lớp **OpenResty (nginx) của ĐHĐN**: lớp này giữ chứng chỉ wildcard `*.udn.vn`, chuyển HTTP sang HTTPS, thêm HSTS, còn app chạy phía sau (ASP.NET ở `tvts`, Passenger ở `lms`). UD_NEXUS đi cùng cách đó nên không tự cấp SSL trên VM; Trung tâm CNTT chỉ cần thêm cấu hình ở mục [Cấu hình proxy gửi Trung tâm CNTT ĐHĐN](#cấu-hình-proxy-gửi-trung-tâm-cntt-đhđn). Cùng một origin: đường `/socket.io/` vào Realtime (cổng 4001), mọi đường còn lại vào Web (cổng 3000). Chỉ khi ĐHĐN trỏ thẳng IP vào VM mà không có proxy phía trước thì mới thêm Caddy vào compose production ở `T-114`.
  - Kết nối từ proxy vào VM: `docker-compose.yml` chỉ publish Web và Realtime ở `127.0.0.1`. Nếu proxy ĐHĐN nằm ở máy khác, compose production phải publish hai cổng này trên **IP nội bộ** của VM (không dùng `0.0.0.0`) và chỉ cho IP của proxy kết nối. Lưu ý cổng do Docker publish đi vòng qua `ufw`, nên giới hạn bằng địa chỉ bind và tường lửa của ĐHĐN, không dựa vào `ufw`. Postgres, Redis, MinIO không publish ra ngoài; MinIO build từ mã nguồn đã ngừng cập nhật (ADR-10) nên càng phải giữ trong mạng Docker.
  - `WEB_ORIGIN=https://nexus.udn.vn` là biến bắt buộc trong compose production, như compose staging. Cookie `Secure` và redirect URI OIDC đều lấy từ biến này, không đọc header `Host` hay `X-Forwarded-Proto`, nên chạy sau proxy chấm dứt TLS vẫn đúng.
  - **IP client sau proxy:** Next.js route handler và Socket.IO **không có** cài đặt `trust proxy` như Express. Sau proxy, IP kết nối luôn là IP của proxy: giới hạn theo IP (đăng nhập 10/phút/IP, nhập mã mời 30/giờ/IP) sẽ chặn chung cả trường. Ngược lại, lấy phần tử đầu của `X-Forwarded-For` thì người dùng tự đặt header là giả được IP. Vì vậy Web lấy IP qua một hàm dùng chung là `resolveClientIp` (`apps/web/lib/security/client-ip.ts`, [ADR-28](06-tradeoff.md)), theo nguồn khai báo ở `CLIENT_IP_SOURCE`: `forwarded` (production, sau OpenResty của ĐHĐN) đi từ cuối `X-Forwarded-For`, bỏ các hop thuộc `TRUSTED_PROXY_IPS` (IP hoặc dải CIDR của proxy), hop đầu tiên không tin cậy là IP người dùng; `cloudflare` (staging, sau Cloudflare Tunnel) đọc `CF-Connecting-IP`; `direct` (mặc định, chạy cục bộ) lấy phần tử cuối của `X-Forwarded-For`, người dùng tự đặt header là giả được nên chỉ được nhận khi `WEB_ORIGIN` là localhost. Ví dụ một lớp OpenResty ở `forwarded`: người dùng gửi `X-Forwarded-For: 1.2.3.4`, proxy chuyển tiếp `1.2.3.4, <IP thật>`, hàm lấy `<IP thật>`. Production cần Trung tâm CNTT xác nhận IP của từng lớp proxy (xem checklist) để đặt `TRUSTED_PROXY_IPS`.
- **Lưu trữ tệp (S3-compatible):** dùng **MinIO** nội bộ trong Docker Compose (nói chuẩn S3 API qua biến `S3_ENDPOINT`), giúp chạy 0 đồng trên Staging lẫn hạ tầng ĐHĐN và chuyển sang Cloudflare R2/S3 bất kỳ lúc nào mà không sửa code.
- **Kiểm tệp dự thi (API-37) và thể lệ PDF (API-86):** Web kiểm cấu trúc PDF ngay khi nhận tệp, không cần dịch vụ riêng (ADR-53). Máy đã chạy ClamAV trước T-532 còn volume chữ ký `clamav-data` không dùng nữa; `docker compose up -d --remove-orphans` gỡ container cũ nhưng không xóa volume này.
  - Sự kiện `SUBMISSION_FILE_SCAN` chỉ còn cho tệp `PENDING` tải lên trước T-532. Khi sự kiện hết 10 lần thử, khắc phục lỗi ở kho tệp rồi đưa đúng sự kiện `FAILED` về `PENDING`, đặt lại số lần thử và thời điểm chạy. Worker sẽ kiểm tra lại object. Nếu object bị thiếu hoặc sai SHA-256, yêu cầu đội tải lại bản hợp lệ theo quy trình của vòng.
  - Giới hạn RAM của các container chạy lâu trên staging cộng lại là 4.125 GiB. Nếu tính cả `migrate` và `minio-init`, tổng là 4.75 GiB. Web chạy 3 tiến trình trong 1.5 GiB (ADR-54), đổi bằng `WEB_PROCESSES` và `WEB_MEM_LIMIT`. Dùng các mức này khi cấu hình máy 8 GB. Trong mức này, Realtime một tiến trình và nginx 128 MB đã đo giữ được 5.000 kết nối WebSocket; muốn nhiều hơn thì xem [tối ưu kết nối Realtime](toi-uu-ket-noi-realtime.md#bật-nhiều-tiến-trình). Theo dõi `docker stats` khi có tải sử dụng thật. Dựng image tách khỏi lượt nghiệm thu tài nguyên chạy dịch vụ.
  - Khi thay phiên bản, Web cũ có thể còn ghi vài tệp `PENDING`; Worker mới tự kiểm các tệp này.
- **Email giao dịch (Transactional Email):** dùng SMTP chính thức ĐHĐN hoặc dịch vụ chuyên dụng (Resend / AWS SES / Postmark) đã cấu hình đủ bản ghi DNS **SPF, DKIM, DMARC** để thư mời Giám khảo, Cố vấn, BTC và thông báo kết quả không rơi vào Spam.
  - Local Dev và CI gửi mọi thư (gồm mã OTP xác minh email trường, `T-020`) vào **Mailpit**: xem thư ở cổng `8025`, test tích hợp đọc mã qua API của Mailpit. Mailer dùng chung cấu hình `SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM`; staging và production chỉ đổi biến môi trường sang nhà cung cấp thật (`T-044`): `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. Web (OTP) và Worker (thông báo qua Outbox) dùng chung các biến này. SPF và DMARC là bản ghi DNS của tên miền trong `MAIL_FROM`; DKIM do nhà cung cấp ký qua bản ghi DNS họ cấp, hoặc ký trong ứng dụng bằng `MAIL_DKIM_DOMAIN`, `MAIL_DKIM_SELECTOR`, `MAIL_DKIM_PRIVATE_KEY` khi SMTP không tự ký. Trên staging đặt các biến này ở GitHub Environment `staging` (`SMTP_USER`, `SMTP_PASS`, `MAIL_DKIM_PRIVATE_KEY` là Secret, còn lại là Variable); để trống thì thư vào Mailpit.
  - Kiểm tra staging bằng một thông báo thử tới hộp thư được phép nhận. Trong thư gốc, kiểm tra `Authentication-Results` có `spf=pass`, `dkim=pass`, `dmarc=pass` và đối chiếu tên miền gửi. Khi lưu minh chứng, che địa chỉ người nhận và nội dung riêng tư.
  - Nếu Outbox báo `FAILED` với `RECONCILIATION_REQUIRED`, SMTP đã nhận thư nhưng Worker không xác nhận được bản ghi `EMAIL` sau ba lần ghi. Worker dừng sự kiện nên có thể còn người chưa nhận. Đối chiếu lịch sử gửi của nhà cung cấp với các dòng `EMAIL` theo mã sự kiện và người nhận trước khi xử lý tiếp. Chỉ gửi bù cho người chưa được gửi.

### Bật Web Push (T-085)

Bỏ trống các biến `VAPID_*` thì Worker tắt Web Push và gửi thông báo qua email. Người quản trị môi trường tự sinh khóa và đặt, mỗi môi trường một cặp riêng:

1. Chạy `pnpm --filter @ud-nexus/worker exec web-push generate-vapid-keys` trên máy cá nhân.
2. Trên GitHub Environment `staging`, đặt `VAPID_PRIVATE_KEY` là Secret, `VAPID_PUBLIC_KEY` và `VAPID_SUBJECT` là Variable. `VAPID_SUBJECT` là `mailto:` hoặc `https://` để dịch vụ push liên hệ. Chạy máy cục bộ thì đặt trong `.env`.
3. Triển khai lại. Worker dừng khi khởi động nếu thiếu một trong ba biến hoặc hai khóa không cùng cặp. Web chỉ nhận `VAPID_PUBLIC_KEY`; có biến này thì trang `/notifications` mới hiện phần bật Web Push (T-130).

Đổi cặp khóa làm mọi đăng ký cũ bị từ chối, người dùng phải đăng ký lại; trong lúc đó họ nhận email. Worker cần kết nối HTTPS ra `fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.notify.windows.com` và `*.push.apple.com`.

### Cấu hình proxy gửi Trung tâm CNTT ĐHĐN

Gửi đoạn dưới đây kèm IP nội bộ của VM. `<IP-VM>` là địa chỉ VM mà proxy gọi tới; compose production publish cổng 3000 và 4001 trên đúng địa chỉ đó và chỉ cho IP của proxy kết nối.

```nginx
# Đặt ở khối http (nếu chưa có): giữ kết nối thường cho request không nâng cấp WebSocket.
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    server_name nexus.udn.vn;
    # listen 443 ssl, chứng chỉ *.udn.vn và chuyển HTTP sang HTTPS: giữ như các trang *.udn.vn khác.

    client_max_body_size 25m;

    location ^~ /socket.io/ {
        client_max_body_size 1m;
        proxy_pass http://<IP-VM>:4001;
        proxy_http_version 1.1;
        proxy_buffering off;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 5s;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }

    location / {
        proxy_pass http://<IP-VM>:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 5s;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
        proxy_buffer_size 16k;
        proxy_buffers 4 32k;
        proxy_busy_buffers_size 32k;
    }
}
```

| Dòng | Vì sao cần |
|---|---|
| `location /socket.io/` với `Upgrade`, `Connection` | Chat, thông báo và Phiên ghép đội chạy qua Socket.IO. Thiếu hai header này thì WebSocket không nâng cấp được, client tụt về long-polling hoặc mất kết nối. |
| `client_max_body_size 25m` | Mỗi request tải lên một tệp tối đa 20 MB (tệp dự thi API-37, thể lệ API-86, báo cáo NCKH API-142), cộng phần đầu multipart. Mặc định của nginx là 1 MB, mọi tệp lớn hơn sẽ bị trả 413 trước khi tới app. Giới hạn 5 tệp mỗi bài nộp là cộng dồn qua nhiều request, không cần 100 MB. |
| `proxy_read_timeout 120s` | Socket.IO gửi ping mỗi 25 giây. Thời gian chờ không được thấp hơn 60 giây, nếu không proxy cắt kết nối đang mở. |
| `X-Forwarded-For $proxy_add_x_forwarded_for` | **Nối thêm** IP client vào cuối header. Hàm đọc IP (`resolveClientIp`, `CLIENT_IP_SOURCE=forwarded`) đi từ cuối, bỏ các hop thuộc `TRUSTED_PROXY_IPS`; phần tử bên trái IP người dùng do người dùng gửi nên không dùng. Cần biết proxy nối thêm hay ghi đè và IP của từng lớp để khai đủ `TRUSTED_PROXY_IPS`. |
| `X-Forwarded-Proto`, `Host` | Proxy ĐHĐN kết thúc TLS nên dùng `$scheme`. Trên staging, nginx nhận HTTP từ cloudflared nên giữ `X-Forwarded-Proto` do Cloudflare đặt. Cookie `Secure` và redirect URI OIDC lấy từ `WEB_ORIGIN`. |
| Chuyển HTTP sang HTTPS | Trên production, proxy ĐHĐN phải chuyển hướng ở cổng 80. Cần chốt với Trung tâm CNTT vì không phải trang `*.udn.vn` nào cũng tự chuyển. Trên staging, nginx trả 308 khi `X-Forwarded-Proto` là `http`. Kiểm tra bằng `curl -I http://<tên-miền>/`: phải nhận 301 hoặc 308 sang `https://`. |

### Checklist đề xuất & tiếp nhận máy chủ ĐHĐN (TV1 phụ trách)

- [ ] **VM Linux:** Ubuntu 24.04 LTS, tối thiểu 4 vCPU, 8 GB RAM, ≥ 100 GB SSD, cài Docker Engine + Docker Compose plugin.
- [x] **Tên miền:** ĐHĐN đã cấp `nexus.udn.vn`.
- [ ] **Proxy ĐHĐN:** gửi [cấu hình proxy](#cấu-hình-proxy-gửi-trung-tâm-cntt-đhđn) và nhận xác nhận đã áp (WebSocket `/socket.io/`, `client_max_body_size 25m`, thời gian chờ, `X-Forwarded-For` nối thêm).
- [ ] **Proxy kết nối vào VM:** hỏi proxy nằm trên chính VM hay máy khác, và IP của proxy. Proxy ở máy khác thì mở cổng 3000 (Web) và 4001 (Realtime) trên IP nội bộ của VM, chỉ cho IP của proxy.
- [ ] **Số lớp proxy và `X-Forwarded-For`:** hỏi có bao nhiêu lớp proxy/load balancer trước VM, và mỗi lớp **nối thêm** IP vào `X-Forwarded-For` hay **ghi đè** header. Xin cả IP hoặc dải CIDR của từng lớp để đặt `TRUSTED_PROXY_IPS`.
- [ ] **Tường lửa chiều ra (Outbound HTTPS):** cho phép VM gọi ra Google OIDC (`accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com`), kiểm tra liên kết công khai (`QT8`: Google Drive/Docs, Figma, GitHub…) và cổng gửi email.
- [ ] **Lấy image:** nên build image trên GitHub Actions, đẩy lên GitHub Container Registry, VM chỉ cần ra được `ghcr.io` để pull. Nếu buộc phải build trên VM thì VM còn phải ra được `github.com` và `proxy.golang.org` (build MinIO), `registry.npmjs.org` (pnpm) và `deb.debian.org` (stage `migrate` cài `openssl`). Tường lửa trường thường chặn các địa chỉ này.
- [ ] **OAuth Google Production:** project riêng, màn hình đồng ý ở trạng thái Production với authorized domain `udn.vn` và redirect URI `https://nexus.udn.vn/api/v1/auth/oidc/google/callback`. Nếu Google yêu cầu xác minh quyền sở hữu tên miền `udn.vn` (bản ghi TXT của Google Search Console trên DNS `udn.vn`, đặt ở VNPT/VDC) thì chỉ Trung tâm CNTT ĐHĐN làm được, nên hỏi ngay khi gửi cấu hình proxy.
- [ ] **Sao lưu ngoài VM:** có thư mục NAS / kho lưu trữ ngoài VM (hoặc bucket S3/R2) để đẩy bản sao lưu `pg_dump` mã hóa hằng đêm.

Lý do chọn và các phương án khác: xem [06 · Tradeoff](06-tradeoff.md).

## Dựng máy Staging và tự triển khai (`T-048`)

Mỗi commit mới trên `develop` chạy workflow `deploy-staging` (`.github/workflows/deploy-staging.yml`) trên **GitHub Actions self-hosted runner đặt ngay trên máy Staging**. Runner tự kết nối ra GitHub nên không phải mở SSH ra Internet hay lưu khóa SSH trong GitHub. Các bước:

1. Kiểm tra cấu hình Compose, phiên bản Compose (≥ 5.1) và `POSTGRES_PASSWORD` (chỉ ký tự an toàn trong URL). Sai ở đâu thì dừng ở đây và nêu tên biến hoặc phiên bản.
2. Sao lưu CSDL bằng `pg_dump` vào `~/ud-nexus-backups` của người dùng chạy runner (giữ 14 bản gần nhất).
3. Build image từ đúng commit.
4. `docker compose up -d --wait`: service `migrate` áp migration và seed danh mục trước, rồi mới thay `web`, `realtime`, `worker`, rồi `nginx`, sau cùng là `cloudflared`. Migration lỗi thì app cũ vẫn chạy và job báo đỏ kèm log.
5. Gọi `WEB_ORIGIN` qua Cloudflare Tunnel để chắc staging trả lời từ Internet.

Cấu hình staging nằm ở `docker-compose.staging.yml`, ghép đè lên `docker-compose.yml`:

- Không publish cổng nào ra máy chủ. Lối vào duy nhất: `cloudflared` → `nginx:80` → `web` / `realtime`.
- `WEB_ORIGIN` HTTPS, client OAuth Google của staging, tắt đăng nhập dev.
- Thư vẫn vào Mailpit (không gửi ra ngoài) cho tới `T-044`.
- Volume tách riêng theo project `ud-nexus-staging`.

### Việc làm một lần trên máy (TV1)

Các bước dưới đây chạy trên máy Ubuntu 24.04 bằng tài khoản quản trị. Chỉ làm một lần.

Làm bước 5 (bí mật) **trước** bước 4 (runner): runner vừa đăng ký xong là nhận ngay job `deploy-staging` đang chờ, thiếu bí mật thì job báo đỏ. Job chờ quá 24 giờ thì GitHub hủy, khi đó chạy tay lại.

Kiểm tra máy trước: `lsb_release -a; nproc; free -h; df -h /; lsblk -d -o NAME,ROTA,SIZE`. Cần Ubuntu 24.04, 8 GB RAM (4 GB vẫn chạy nhờ swap nhưng build chậm), còn trống ít nhất 40 GB, nên là SSD (`ROTA` = 0).

1. **Chạy 24/7.**
   - Tắt giao diện đồ họa: `sudo systemctl set-default multi-user.target`.
   - Không ngủ khi gập nắp: trong `/etc/systemd/logind.conf` đặt `HandleLidSwitch=ignore` và `HandleLidSwitchExternalPower=ignore`, rồi `sudo systemctl restart systemd-logind`.
   - Tắt hẳn chế độ ngủ: `sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target`.
   - BIOS: bật chế độ bảo vệ pin hoặc giới hạn sạc (*Primarily AC Use*, *Battery Conservation*, tùy hãng); pin laptop cũ cắm sạc liên tục dễ phồng, tháo được thì tháo. Nếu BIOS có *Power on after AC loss* thì bật để máy tự lên sau khi mất điện.
   - Cắm cáp LAN, đặt IP cố định (DHCP reservation) trên router. Chỉ có Wi-Fi vẫn chạy được vì tunnel tự kết nối ra.
   - Swap 4 GB:
     ```bash
     sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
     echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
     ```
2. **Docker.** Cài Docker Engine và Compose plugin từ kho apt chính thức của Docker (cần Compose ≥ 5.1, bản CI `compose-smoke` đã kiểm; bản cũ hơn có thể coi `minio-init` và `migrate` thoát mã 0 là lỗi khi chạy `up --wait`, và workflow sẽ dừng ngay nếu gặp bản cũ):
   ```bash
   sudo apt-get update && sudo apt-get install -y ca-certificates curl
   sudo install -m 0755 -d /etc/apt/keyrings
   sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
   sudo chmod a+r /etc/apt/keyrings/docker.asc
   echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list
   sudo apt-get update
   sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
   sudo systemctl enable --now docker
   docker compose version
   ```
   Nếu kho apt cho bản dưới 5.1, cài tệp `docker-compose` của bản v5.1.4 từ trang Releases của `docker/compose` vào `/usr/local/lib/docker/cli-plugins/` (đúng bản CI dùng).
3. **Tailscale (SSH quản trị).** `curl -fsSL https://tailscale.com/install.sh | sh`, rồi `sudo tailscale up --ssh`. Từ đó SSH bằng tên máy trong tailnet; không mở cổng 22 trên router.
4. **Runner GitHub Actions.**
   - Tạo người dùng riêng: `sudo adduser --disabled-password --gecos "" deploy && sudo usermod -aG docker deploy`.
   - Vào GitHub: *Settings → Actions → Runners → New self-hosted runner* (Linux x64). Trang này cho lệnh tải runner và token (hết hạn sau khoảng 1 giờ). Chạy dưới quyền `deploy`:
     ```bash
     sudo -iu deploy
     mkdir actions-runner && cd actions-runner
     # dán lệnh curl và tar từ trang GitHub, rồi:
     ./config.sh --url https://github.com/cat1454/UD_NEXUS --token <TOKEN> --labels staging --name ud-nexus-staging --unattended
     exit
     ```
   - Cài thành dịch vụ (chạy trong thư mục runner): `cd /home/deploy/actions-runner && sudo ./svc.sh install deploy && sudo ./svc.sh start`. Trang *Runners* phải hiện runner **Idle** với nhãn `self-hosted`, `Linux`, `X64`, `staging`.
   - Runner chỉ nhận job có nhãn `staging`. Các workflow CI khác vẫn chạy trên `ubuntu-latest`.
5. **GitHub Environment `staging`.**
   - Thêm các bí mật `POSTGRES_PASSWORD`, `MINIO_ROOT_PASSWORD` và `OTP_HMAC_SECRET` (bảng ở mục OAuth phía trên), mỗi cái sinh riêng bằng `openssl rand -hex 32` và lưu vào trình quản lý mật khẩu. Không đổi `POSTGRES_PASSWORD` sau lần triển khai đầu: volume Postgres đã khởi tạo bằng mật khẩu đó.
   - Giữ quy tắc *Deployment branches* chỉ cho `develop`.
6. **Cloudflare Tunnel `ud-nexus-staging`.** Trong *Zero Trust → Networks → Tunnels → Public hostnames*, chỉ cần một dòng; việc chia `/socket.io/` do nginx làm:

   | Hostname | Path | Service |
   |---|---|---|
   | `staging.danangtoiiu.live` | (trống) | `http://nginx:80` |

   `cloudflared` chạy trong cùng mạng Compose nên gọi được tên service. WebSocket đi qua tunnel mặc định.

   **Chuyển từ cách cũ** (hai dòng `socket.io` → `http://realtime:4001` và (trống) → `http://web:3000`): đợi lần triển khai có service `nginx` báo xanh, rồi sửa dòng (trống) thành `http://nginx:80` và xóa dòng `socket.io`. Trước khi sửa, hai dòng cũ vẫn chạy bình thường vì nginx chỉ đứng thêm bên cạnh. Có sự cố với nginx thì đặt lại hai dòng cũ là quay về ngay, không cần triển khai lại.
7. **Lần triển khai đầu.** Chạy tay workflow: *Actions → deploy-staging → Run workflow* (nhánh `develop`); lần đầu build trên laptop có thể mất 10–20 phút. Sau đó mở `https://staging.danangtoiiu.live` và đăng nhập bằng tài khoản Google nằm trong danh sách test user.

Lỗi hay gặp lần đầu:

- Job dừng ở bước kiểm tra: đọc dòng `::error::` (thiếu bí mật, Compose cũ, mật khẩu có ký tự lạ).
- Build bị hệ điều hành dừng vì hết RAM: xem `free -h`, tăng swap lên 8 GB.
- Trang báo lỗi 502 hoặc 1033 của Cloudflare: `cloudflared` chưa chạy hoặc Public hostname chưa trỏ `http://nginx:80`; xem `docker compose logs cloudflared`.
- Khi gặp 502, xem `docker compose logs nginx web realtime`. Access log staging ghi mã HTTP và `upstream_status` (hiển thị sau `upstream=`), bỏ query và Referer, che token trong đường dẫn mời. Server công khai giới hạn error log ở mức `crit` trở lên vì lỗi thông thường có thể ghi lại nguyên URL và Referer.
- Chat realtime không kết nối: kiểm tra khối `location /socket.io/` trong `docker/nginx/staging.conf` và `docker compose logs nginx realtime`.
- Tải tệp báo lỗi 413: `client_max_body_size` trong `docker/nginx/staging.conf` nhỏ hơn tệp.

### Vận hành

Mọi lệnh dưới đây chạy trong thư mục làm việc của runner (`~deploy/actions-runner/_work/UD_NEXUS/UD_NEXUS`) và cần đặt trước hai biến:

```bash
export COMPOSE_PROJECT_NAME=ud-nexus-staging COMPOSE_FILE=docker-compose.yml:docker-compose.staging.yml
```

- **Xem trạng thái và log:** `docker compose ps`, `docker compose logs -f --tail 100 web`.
- **Triển khai lại cùng commit** (ví dụ sau khi đổi bí mật): chạy tay workflow `deploy-staging`.
- **Quay lại bản trước:** revert PR gây lỗi trên `develop`; workflow tự triển khai lại. Nếu migration đã xóa dữ liệu, khôi phục bản sao lưu ngay trước lần triển khai lỗi:
  ```bash
  gunzip -c ~deploy/ud-nexus-backups/pre-deploy-<thời điểm>-<sha>.sql.gz | docker compose exec -T postgres psql -U udnexus -d udnexus
  ```
  Khôi phục vào CSDL đã xóa trắng: dừng `web`, `realtime`, `worker`, rồi `DROP SCHEMA public CASCADE; CREATE SCHEMA public;` trước khi nạp.
- **Xóa sạch staging** (mất dữ liệu): `docker compose down -v`. Lần triển khai sau dựng lại từ đầu.

## Triển khai Production (`T-114`)

`docker-compose.production.yml` ghép đè lên `docker-compose.yml`. Cấu hình đã có test (`pnpm test:compose:config`) nhưng **chưa chạy trên VM ĐHĐN**: phần dưới cần làm khi nhận máy và khi Trung tâm CNTT trả lời các mục trong checklist.

### Chuẩn bị một lần

1. Cài Docker như staging (mục *Docker* ở phần dựng máy Staging). Lấy mã nguồn đúng tag phát hành: `git clone --branch v0.9.0 --depth 1 <repo> /opt/ud-nexus`.
2. Tạo `/etc/ud-nexus/production.env`, chủ sở hữu `root`, quyền `0600`, không đưa vào repo. Thiếu biến bắt buộc nào thì Compose dừng và nêu tên biến đó.

   | Biến | Giá trị |
   |---|---|
   | `RELEASE_TAG` | Tag đang triển khai, ví dụ `v0.9.0` |
   | `WEB_ORIGIN` | `https://nexus.udn.vn` |
   | `PROXY_BIND_IP` | IP nội bộ của VM mà proxy ĐHĐN gọi tới. Proxy chạy cùng máy thì `127.0.0.1`. Không dùng `0.0.0.0` |
   | `TRUSTED_PROXY_IPS` | IP hoặc CIDR của từng lớp proxy, theo xác nhận của Trung tâm CNTT |
   | `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PASSWORD` | Mật khẩu sinh bằng `openssl rand -hex 32`, không đổi sau lần chạy đầu |
   | `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `S3_BUCKET` | Tài khoản gốc, chỉ dùng để quản trị kho tệp |
   | `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Khóa riêng của ứng dụng, tạo ở bước 3 |
   | `OTP_HMAC_SECRET`, `LOG_HMAC_KEY` | Mỗi khóa sinh riêng bằng `openssl rand -hex 32` |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Client OAuth của project Production |
   | `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Nhà cung cấp thư thật |
   | `OPS_ALERT_URL` (nên có) | Webhook `https://` của nhóm trực, nhận cảnh báo Outbox |
   | `VAPID_*` (tùy chọn) | Xem mục *Bật Web Push* |

3. Tạo khóa kho tệp cho ứng dụng trước khi chạy app:

   ```bash
   cd /opt/ud-nexus
   export COMPOSE_PROJECT_NAME=ud-nexus-production COMPOSE_FILE=docker-compose.yml:docker-compose.production.yml COMPOSE_ENV_FILES=/etc/ud-nexus/production.env
   docker compose up -d --build --wait minio
   docker compose exec minio mc admin user add local <S3_ACCESS_KEY_ID> <S3_SECRET_ACCESS_KEY>
   docker compose exec minio mc admin policy attach local readwrite --user <S3_ACCESS_KEY_ID>
   ```

4. Cài lịch sao lưu theo mục *Sao lưu và khôi phục*, đặt `BACKUP_PROJECT=ud-nexus-production`.

### Mỗi lần triển khai

Không triển khai trong ngày có Phiên ghép đội. Cần một người trực trong 1 giờ sau đó.

1. Sao lưu tay với `BACKUP_LABEL=pre-migration` và kiểm tra log có `backup.finish`.
2. `git fetch --tags && git checkout <tag>`, rồi sửa `RELEASE_TAG` thành đúng tag đó.
3. `docker compose build` rồi `docker compose up -d --wait --remove-orphans`. Migration lỗi thì app cũ vẫn chạy.
4. Kiểm tra: `docker compose ps` đều `healthy`; `curl -fsS https://nexus.udn.vn/api/v1/health/ready`; đăng nhập Google; mở hai tab và gửi một tin nhắn để thử WebSocket; tải lên một tệp gần 20 MB.
5. Kiểm IP người dùng: đăng nhập từ hai mạng khác nhau. Nếu giới hạn đăng nhập chặn chung cả hai thì `TRUSTED_PROXY_IPS` đang thiếu một lớp proxy.

**Quay lại bản trước:** `git checkout <tag cũ>`, đổi `RELEASE_TAG` về tag cũ rồi `docker compose up -d --wait --no-build`. Image cũ còn trên máy nên không phải build lại. Nếu bản mới đã xóa cột hoặc bảng, khôi phục bản `pre-migration`.

### Sự kiện Outbox FAILED

Có `OPS_ALERT_URL` thì mỗi 5 phút Worker báo số sự kiện mới chuyển sang `FAILED` theo loại. Sự kiện chưa xử lý được nhắc lại sau 24 giờ. Tin báo không chứa dữ liệu người dùng. Worker dừng hẳn thì không báo được, nên vẫn cần dịch vụ uptime gọi `/api/v1/health/ready`.

1. Xem sự kiện nào hỏng và vì sao:

   ```bash
   docker compose exec postgres psql -U <POSTGRES_USER> -d <POSTGRES_DB> -c "SELECT id, event_type, attempts, last_error, created_at FROM outbox_events WHERE status = 'FAILED' ORDER BY created_at DESC LIMIT 50"
   ```

2. Xử lý theo `last_error`:

   | `last_error` | Việc cần làm |
   |---|---|
   | `DELIVERY_FAILED`, `RETRY_LIMIT` | Sửa nguyên nhân (SMTP, kho tệp) theo log Worker, rồi chạy lại ở bước 3 |
   | `RECONCILIATION_REQUIRED` | Thư có thể đã gửi cho một số người. Đối chiếu với nhà cung cấp thư trước, xem mục *Email giao dịch*. Không chạy lại ngay |
   | `INVALID_PAYLOAD` | Lỗi mã nguồn. Mở issue nhãn `bug`, không chạy lại |

3. Chạy lại đúng sự kiện đã xử lý xong nguyên nhân:

   ```sql
   UPDATE outbox_events SET status = 'PENDING', attempts = 0, available_at = now(), last_error = NULL WHERE id = '<id>' AND status = 'FAILED';
   ```

## Quy trình CI/CD

```mermaid
flowchart LR
    PR[PR vào develop] --> CI[CI: lint, typecheck,<br/>migrate, build, test]
    CI -->|xanh + approve chốt TV1| M[Merge develop]
    M --> S[Tự triển khai staging]
    S --> R[Review tuần trên staging]
    R -->|phát hành| T[Merge develop → main,<br/>gắn tag vX.Y.Z]
    T --> P[Triển khai production<br/>thủ công, có người trực]
```

- CI phủ đủ 5 bước như đặc tả: cài đặt → kiểm tra tĩnh → migration → build → test. Workflow `ci` (`.github/workflows/ci.yml`, `T-010`) chạy trên mọi PR vào `develop`, `main` và mỗi lần push lên hai nhánh này. Các bước chia vào 3 job chạy song song; bước migration nằm ở job `db-migrate`:
  - `build-test`: `pnpm install --frozen-lockfile`, Prettier, lint, typecheck, `pnpm build`, test đơn vị của mọi gói, test tích hợp Worker trên Redis, test cấu hình Compose, rồi cài Chromium và chạy E2E/axe (`T-043`).
  - `db-migrate`: PostgreSQL 17 dạng service container; áp migration, kiểm tra schema Prisma (`prisma/schema/`) khớp CSDL, seed hai lần và chạy `test:integration` của gói `db`. Khi có test tích hợp cần Redis hoặc Mailpit, thêm service tương ứng vào job này.
  - `compose-smoke`: build image và dựng toàn bộ stack Docker Compose (`pnpm test:compose`, `T-009`).
  - Lọc theo tệp (#235): trên PR, mỗi job xét diff của cả PR so với nhánh đích bằng `scripts/ci/change-scope.mjs`. PR chỉ sửa tài liệu (trừ `docs/design/data/api.json`, tệp test của `packages/core` đọc) thì `build-test` chỉ chạy Prettier, còn `db-migrate` và `compose-smoke` không chạy bước nào. `compose-smoke` chỉ build image khi PR đụng Docker, Compose, phụ thuộc, Prisma/seed, mã khởi động Realtime/Worker, health check của Web, `env.ts` hay `packages/mailer`. Job vẫn chạy và báo đạt để giữ nguyên check bắt buộc. Push lên `develop`/`main` luôn chạy đủ. Cache store pnpm chỉ ghi khi push, PR chỉ đọc (`.github/actions/pnpm-install`).
- Workflow `deploy-staging` tự triển khai mỗi commit mới trên `develop` lên Staging (mục [Dựng máy Staging và tự triển khai](#dựng-máy-staging-và-tự-triển-khai-t-048)).
- Bộ kiểm tra kế hoạch (`.github/actions/plan-check`) kiểm tra `plan.json`, `02-tasks.md` và bộ tài liệu/sheet thiết kế khi PR sửa thư mục `docs/project`, `docs/design`, `scripts/project` hoặc `scripts/design`. Với PR, nó chạy trong job của `pr-gate` và ghi status `plan`. Sau khi merge, workflow `plan-check` chạy lại trên `develop` và `main`.
- Workflow `pr-gate` kiểm tra mọi PR vào `develop` và `main`: bắt buộc đúng chuẩn tên nhánh, đầy đủ PR body + `Closes #<issue>` + `**Task:** T-xxx` + **ảnh chụp minh chứng** (`pr-body-and-image`), đồng thời tự gắn Tuyền (`@lacachua`) và Ngọc (`@hmngoc476`) review mọi PR, chỉ tính review của 3 người này cùng Phú (`@cat1454`), và yêu cầu Phú approve chốt với PR của thành viên (`pr-cross-review`).
- Production chỉ triển khai từ tag, có người trực trong 1 giờ sau triển khai. **Không triển khai production trong ngày có Phiên ghép đội** (thứ Tư, Chủ nhật và 3 tối trước hạn chốt).

### E2E và artifacts trong CI (T-043)

Sau các bước build/test hiện có, `build-test` chạy `pnpm --filter @ud-nexus/web --fail-if-no-match exec playwright install chromium`, rồi `pnpm test:e2e`. GitHub Actions đặt `CI=true`: Playwright dùng bản production vừa được `pnpm build` tạo, không build lần hai. Launcher `apps/web/e2e/start-server.mjs` chép static/public vào output standalone và mở server riêng trên `127.0.0.1:3100`; không dùng lại server cũ.

E2E gồm smoke, axe và trang mẫu design system (`T-037`) ở ba khung 375, 1024 cảm ứng và 1280 px, kèm ca đối chứng. Test thất bại sau retry trả exit khác 0, làm job `build-test` thất bại; không `continue-on-error`, không bỏ test. Bước `actions/upload-artifact@v7` chạy khi job chưa bị hủy (`!cancelled()`), kể cả khi bước trước thất bại, lưu `apps/web/playwright-report/` và `apps/web/test-results/` trong artifact `playwright-report` giữ 7 ngày. Không có file thì bỏ qua upload; không upload cookie, token hoặc storage state.

Tích hợp vào check `build-test` sẵn có để giữ nguyên ba job/check `build-test`, `db-migrate`, `compose-smoke`, cùng trigger, quyền và concurrency. Không thêm workflow trùng hoặc thay branch protection. E2E trang chủ không cần DB/Redis/OAuth; E2E nghiệp vụ sau phải dùng dữ liệu và dịch vụ thử nghiệm riêng, đăng nhập giả lập. Axe không thay thế kiểm tra WCAG thủ công.

## Migration cơ sở dữ liệu

- Mọi thay đổi schema đi qua `prisma migrate`; không sửa tay trên production.
- Thay đổi phá vỡ tương thích theo kiểu **mở rộng → chuyển dữ liệu → thu hẹp** trong 2 lần phát hành (ví dụ thêm cột mới, chép dữ liệu, rồi mới xóa cột cũ ở lần sau).
- Chạy migration trên bản sao dữ liệu staging trước khi lên production.

## Sao lưu và khôi phục

- `pg_dump` hằng đêm, giữ 14 bản, lưu ra kho lưu trữ ngoài VPS và được mã hóa.
- Trước mỗi lần triển khai production: sao lưu thủ công.
- **Diễn tập khôi phục ít nhất 1 lần trước demo** (task T-113) và ghi lại thời gian khôi phục.

### Lịch sao lưu T-113

`scripts/backup/nightly.mjs` (Node 22, Docker, systemd trên Ubuntu) tạo bản `pg_dump -Fc` bằng client PostgreSQL 17 (`postgres:17.12-alpine`, cùng phiên bản với Compose), mã hóa AES-256-GCM và chỉ đổi tên thành `ud-nexus-<thời điểm>.dump.enc` sau khi mọi kiểm tra đạt. Lịch chạy lúc 02:00 giờ Việt Nam, chạy bù sau khi máy bật. Dịch vụ từ chối ghi nếu kho ngoài máy chủ chưa được mount tại `/mnt/ud-nexus-backups`. Dành riêng một kho cho mỗi môi trường, cấp quyền đọc ghi cho tài khoản `deploy` và hỗ trợ khóa `flock`. Chỉ cần chỗ cho bản mã hóa mới ở kho ngoài, không có bản dump chưa mã hóa nào ghi ra đĩa.

Quy trình mỗi lần chạy: dump được truyền thẳng qua bộ mã hóa vào `<tên>.partial` (quyền `0600`); kiểm mã thoát của `pg_dump`, kích thước tối thiểu 1 KiB; `fsync`; giải mã toàn bộ để xác thực tag GCM; `pg_restore --list` đọc danh mục; ghi `<tên>.sha256` (định dạng `sha256sum`); đổi tên bản `.partial` thành tên chính thức. Lỗi ở bất kỳ bước nào thì xóa `.partial`, thoát mã 1 và các bản tốt trước đó không bị đụng tới. Log JSON một dòng mỗi sự kiện: `backup.start`, `backup.finish` (kích thước, sha256, số mục danh mục, thời lượng), `failed`. Mất điện giữa chừng chỉ để lại `.partial`; lần chạy sau ghi chúng vào `staleParts` của `backup.start`, hãy xóa tay.

Kết nối và bí mật (không bí mật nào đi qua tham số dòng lệnh hay log):

| Chế độ | Cấu hình | Khi dùng |
|---|---|---|
| Compose (mặc định của service) | `BACKUP_PROJECT=ud-nexus-staging` | `docker exec` vào container `postgres` của project, dùng `POSTGRES_USER`/`POSTGRES_DB` của chính container, xác thực qua socket nội bộ nên máy chủ không phải lưu mật khẩu CSDL |
| Qua mạng | `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`, `BACKUP_PGPASSWORD_FILE` (tệp `0400`), tùy chọn `BACKUP_DOCKER_NETWORK` | CSDL không nằm trong Compose của máy sao lưu, và để diễn tập |

Khóa mã hóa: 32 byte ngẫu nhiên tại `/etc/ud-nexus/backup.key` (`BACKUP_KEY_FILE`), chủ sở hữu `deploy`, quyền `0400`. Giữ bản dự phòng khóa ở nơi riêng; mất khóa là mất mọi bản. Khi đổi khóa, giữ khóa cũ cho tới khi mọi bản tương ứng hết hạn. Mật khẩu CSDL (chế độ qua mạng) được truyền cho `docker run` bằng biến môi trường `PGPASSWORD` của tiến trình con, nên chỉ lộ cho người đọc được `docker inspect` trong vài giây container chạy.

Cài đặt (chỉ thực hiện trên máy chủ, tài liệu này không tự cài lịch):

```bash
sudo install -D -m 0644 -t /opt/ud-nexus-backup scripts/backup/{nightly,retention,monitor}.mjs
sudo install -m 0644 scripts/backup/ud-nexus-backup*.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start ud-nexus-backup.service
sudo journalctl -u ud-nexus-backup.service -n 20
sudo systemctl enable --now ud-nexus-backup.timer ud-nexus-backup-check.timer
systemctl list-timers ud-nexus-backup.timer
```

Xác nhận đường dẫn Node trong service (`/usr/bin/node`, Node 22) trước khi cài. Theo dõi mã thoát và `backup.finish` trong journal; nếu lỗi, kiểm tra mount, dung lượng, khóa và dịch vụ postgres rồi chạy lại service.

**Chính sách lưu giữ.** Triển khai cả `nightly.mjs` và `retention.mjs`. Mặc định `BACKUP_KEEP=0` tắt xóa tự động. Sau khi xác minh kho ngoài máy chủ và thử khôi phục, đặt `BACKUP_KEEP=14` và `BACKUP_KEEP_WEEKLY=8` trong `/etc/ud-nexus/backup.env`. Sau lần sao lưu thành công, giữ 14 bản mới nhất và thêm bản mới nhất của mỗi tuần có dữ liệu trong 8 tuần cũ hơn (tuần bắt đầu thứ Hai UTC). Bản pre-deploy của workflow có lịch riêng. Đo lại mục tiêu RPO 24 giờ và RTO 2 giờ trên staging.

**Bản trước nghiệm thu và trước migration rủi ro.** Chạy tay với `BACKUP_LABEL`; tên tệp có đuôi `-pre-acceptance` hoặc `-pre-migration` nên script không bao giờ tự xóa (xóa tay khi hết cần, luôn giữ 1 bản trước nghiệm thu):

```bash
sudo -u deploy env BACKUP_LABEL=pre-migration BACKUP_PROJECT=ud-nexus-staging BACKUP_KEY_FILE=/etc/ud-nexus/backup.key \
  flock /mnt/ud-nexus-backups/.backup.lock node /opt/ud-nexus-backup/nightly.mjs backup /mnt/ud-nexus-backups
```

**Cấu hình và cảnh báo.** `/etc/ud-nexus/backup.env` (chủ sở hữu `root`, quyền `0600`, không đưa vào repo):

```ini
BACKUP_DIR=/mnt/ud-nexus-backups
BACKUP_ALERT_URL=<URL webhook Discord, Slack hoặc Google Chat>
```

`BACKUP_DIR` phải là điểm mount của kho ngoài máy (NFS, CIFS, hoặc bucket qua `rclone mount`), khai trong `/etc/fstab`. Không đặt khóa trên kho đó. Backup hoặc kiểm tra lỗi thì systemd chạy `ud-nexus-backup-alert@` gửi webhook. `ud-nexus-backup-check.timer` chạy lúc 08:00 và báo lỗi nếu bản mới nhất cũ quá 24 giờ. Thử cảnh báo sau khi cài: `sudo systemctl start ud-nexus-backup-alert@test.service`. Cảnh báo chạy trên chính máy này nên không báo được khi máy tắt hẳn.

**Đo RPO và RTO trên staging.**

- RPO ≤24 giờ: `node /opt/ud-nexus-backup/monitor.mjs check /mnt/ud-nexus-backups` in `ageHours` của bản mới nhất. Đo ngay trước lần chạy 02:00 kế tiếp để lấy giá trị lớn nhất; một đêm lỗi hoặc chạy trễ là vượt RPO.
- RTO ≤2 giờ: bấm giờ từ lúc quyết định khôi phục (gồm lấy khóa dự phòng) tới khi ứng dụng trỏ vào CSDL mới và `/api/v1/health` đạt. Ghi từng mốc; `restoreMs` trong log chỉ là phần nạp dữ liệu.
- So dữ liệu (sau khi đã áp migration mới nhất): dừng `web`, `realtime`, `worker`; `backup`, `restore` sang CSDL mới, rồi chạy lệnh dưới. Đạt khi có `compare.finish` (số dòng từng bảng và tên, loại, trạng thái ràng buộc khớp).

```bash
PGDATABASE=<nguồn> PGHOST=... PGUSER=... BACKUP_PGPASSWORD_FILE=... BACKUP_KEY_FILE=/etc/ud-nexus/backup.key \
  node /opt/ud-nexus-backup/nightly.mjs compare <CSDL mới>
```

**Khôi phục và diễn tập.** Hai lệnh đều kiểm `.sha256` (nếu có) và xác thực GCM trước khi gửi byte nào cho `pg_restore`:

```bash
# Diễn tập an toàn: PostgreSQL 17 dùng một lần, không nối mạng, in số bảng, ràng buộc, migration, bản ghi mẫu
BACKUP_KEY_FILE=/etc/ud-nexus/backup.key node /opt/ud-nexus-backup/nightly.mjs drill "$ARCHIVE"
# Khôi phục vào CSDL MỚI trên một máy chủ (từ chối nếu đã tồn tại hoặc trùng CSDL nguồn; lỗi thì tự xóa CSDL mới tạo)
BACKUP_RESTORE_DB=ud_restore PGHOST=... PGUSER=... BACKUP_PGPASSWORD_FILE=... BACKUP_KEY_FILE=... \
  node /opt/ud-nexus-backup/nightly.mjs restore "$ARCHIVE"
```

Không dùng `restore` để ghi đè CSDL đang chạy; muốn thay CSDL thật thì khôi phục sang tên mới, kiểm tra rồi đổi tên có kế hoạch dừng ứng dụng.

**Kết quả diễn tập thật (16/12/2026, máy phát triển, Docker Desktop, PostgreSQL 17.12).** Nguồn: CSDL `t113` (6 migration, seed, thêm bảng `drill_filler` 400.000 dòng), 159 MB trên đĩa, 35 bảng. Backup qua mạng: 10,7 s, bản mã hóa 10.352.980 byte (dump 10.352.952 byte, 274 mục danh mục). Khôi phục vào CSDL mới `t113_restore` cùng máy chủ: 7,2 s nạp dữ liệu (9,3 s cả lệnh); khôi phục vào PostgreSQL dùng một lần (`drill`): 2,8 s. Đối chiếu nguồn và bản khôi phục: số dòng 35/35 bảng khớp, `_prisma_migrations` 6 dòng cùng băm, cột (357), ràng buộc (203, tên, loại và trạng thái hợp lệ) và index (122) khớp băm, các truy vấn nghiệp vụ (người dùng theo trường, băm toàn bộ `id` bảng lớn) khớp. Khác biệt duy nhất ở `pg_dump -s` là cách PostgreSQL in lại biểu thức `CHECK ... ANY (ARRAY[...])` (thêm ép kiểu, cùng ngữ nghĩa). Ca lỗi: sai mật khẩu thoát mã 1, không tạo tệp, thông báo không chứa mật khẩu; SIGKILL giữa chừng chỉ để lại `.partial`, bản tốt nguyên vẹn; thay đổi một bit, cắt bớt, sai khóa, sai checksum đều bị từ chối trước khi khôi phục. Cần đo lại với dung lượng thật của staging khi vận hành. Test tự động: `node --test scripts/backup/nightly.test.mjs` (cần Docker; tự dựng PostgreSQL và mạng riêng rồi dọn).

## Giám sát

- `GET /api/v1/health/live` và `GET /api/v1/health/ready` trên Web (kèm rewrite `/api/health/*` tương thích cấu hình giám sát; tiến trình Realtime và Worker mở `/health/live` và `/health/ready` trên cổng nội bộ khớp `API-130`, `API-131`); Docker tự khởi động lại tiến trình không khỏe.
- Log có cấu trúc kèm Correlation ID (task `T-082`); định danh người dùng trong log đã ẩn danh hóa.
- Một dịch vụ kiểm tra uptime gọi `/api/v1/health/ready` mỗi phút và báo vào nhóm chat khi lỗi.
- **Theo dõi lỗi runtime & Dead-letter:** tích hợp Sentry (hoặc GlitchTip tự host) bắt ngoại lệ phía Web/Realtime/Worker; cần tài khoản dịch vụ nên chưa làm. Cảnh báo khi `outbox_events` có bản ghi `FAILED` đã có, bật bằng `OPS_ALERT_URL` (xem [Sự kiện Outbox FAILED](#sự-kiện-outbox-failed)).

## Phát hành

| Bản | Khi nào | Nội dung | Điều kiện |
|---|---|---|---|
| `v0.1.0` – MVP | 21/12/2026 trên staging | Luồng cuộc thi lõi | Đạt cổng Milestone 2 |
| `v0.x` | Mỗi cuối tuần trên staging | Kết quả của tuần | CI xanh |
| `v0.9.0` | 04/01/2027 trên production | Đủ 65 chức năng (gồm NCKH & Lab-to-Market) | Đạt cổng Milestone 3 |
| `v1.0.0` | 07/01/2027 (đóng băng tính năng) | Bản phát hành v1.0 sẵn sàng thí điểm ĐHĐN | Đạt kiểm thử chấp nhận; sau mốc này chỉ sửa lỗi |

Mỗi bản phát hành có ghi chú trong `CHANGELOG.md` và GitHub Release.

### Quay lại bản cũ

1. Triển khai lại tag trước đó (image Docker được gắn tag theo phiên bản).
2. Nếu bản mới có migration: chỉ quay lại khi migration theo kiểu mở rộng (không xóa dữ liệu). Nếu đã xóa cột thì khôi phục từ bản sao lưu ngay trước lúc triển khai.
3. Từ bản nâng Redis 8.4.9 lên 8.12.2: khi 8.12 đã ghi lại AOF, 8.4.9 không đọc được dữ liệu và không khởi động (đã thử ngày 02/01/2027). Khi quay lại bản cũ, giữ image `redis:8.12.2-alpine`. Nếu buộc phải hạ Redis, cần bản sao volume chụp trước khi nâng. Merge vào `develop` tự triển khai staging, nên chụp **trước khi merge**:

   ```bash
   ids=$(for s in web realtime worker redis; do docker ps -q --filter label=com.docker.compose.project=ud-nexus-staging --filter label=com.docker.compose.service=$s; done)
   docker stop $ids
   docker run --rm -v ud-nexus-staging_redis-data:/data:ro -v /home/deploy/ud-nexus-backups:/backup redis:8.4.9-alpine tar -C /data -cf /backup/redis-truoc-8.12.tar .
   docker start $ids
   sudo ls -lh /home/deploy/ud-nexus-backups/redis-truoc-8.12.tar
   ```

   Lệnh tìm container theo nhãn vì `docker compose stop/start` báo lỗi khi phiên SSH không có các bí mật của workflow. Tệp nằm ngoài thư mục làm việc của runner để bước checkout không xóa mất. Web ngừng trong lúc chụp.

   Phục hồi: dừng bốn container như trên, chạy lệnh dưới rồi triển khai bản dùng `redis:8.4.9-alpine`. Việc hẹn giờ phát sinh sau lúc chụp sẽ mất.

   ```bash
   docker run --rm -v ud-nexus-staging_redis-data:/data -v /home/deploy/ud-nexus-backups:/backup:ro redis:8.4.9-alpine sh -c 'tar -tf /backup/redis-truoc-8.12.tar >/dev/null && find /data -mindepth 1 -delete && tar -C /data -xf /backup/redis-truoc-8.12.tar'
   ```
4. Ghi biên bản sự cố ngắn vào một issue nhãn `bug`.

## Runbook đêm Phiên ghép đội (19:30 – 20:30)

| Giờ | Việc | Người |
|---|---|---|
| 19:30 | Kiểm tra `/api/v1/health/ready`, dung lượng đĩa, số đăng ký phiên | TV1 |
| 19:45 | Nhắc lịch tự động đã gửi (nhắc trước 15 phút) | TV1 |
| 20:00 | Theo dõi số kết nối WebSocket, độ trễ, lỗi Worker | TV1 |
| 20:02 | Kiểm tra bước ghép phòng xong trong 30 giây | TV1 |
| 20:05 | Theo dõi đợt ghép bổ sung | TV1 |
| 20:15 | Kiểm tra báo cáo vi phạm mới, sẵn sàng tạm ẩn | TV3 hoặc người trực kiểm duyệt |
| 20:30 | Ghi số liệu phiên (số phòng, số đội được lập) vào issue theo dõi | TV1, TV2 |

Khi demo hoặc kiểm thử, BTC/Admin mở **phiên thử** (bắt đầu ngay, cùng thời lượng) thay vì chờ 20:00; các bước theo dõi giữ nguyên.

Nếu Realtime lỗi trước 20:00: hoãn phiên, hệ thống tự ghi quyền ưu tiên cho đợt sau, gửi thông báo cho người đã đăng ký.
