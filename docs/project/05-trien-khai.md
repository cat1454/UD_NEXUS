# 05 · Triển khai và vận hành

## Các môi trường

| Môi trường | Mục đích | Cách chạy | Dữ liệu | Đăng nhập |
|---|---|---|---|---|
| **Máy cá nhân (Local Dev)** | Phát triển & test hằng ngày (mỗi người độc lập, không dùng chung DB local) | `docker compose up` (Postgres, Redis, MinIO, Mailpit cục bộ) | Seed ĐHĐN mẫu | Đăng nhập giả lập; OAuth Google client local nếu cần thử thật |
| **CI** | Kiểm tra mọi PR | GitHub Actions, PostgreSQL, Redis và Mailpit dạng service container | Tạo mới mỗi lần chạy | Đăng nhập giả lập |
| **Staging** | Tích hợp nhóm, review cuối tuần, kiểm thử tải, BTC dùng thử | **Máy chủ Ubuntu 24.04 tự dựng** (TV1 thiết lập, `T-048`), tự triển khai khi merge vào `develop` | Dữ liệu mẫu, xóa được | OAuth Google riêng cho staging |
| **Production** | Nghiệm thu 09/01/2027 và vận hành cuộc thi thật ĐHĐN | **Máy chủ / VM ĐHĐN** (`T-114`), triển khai thủ công từ tag trên `main` | Dữ liệu thật, sao lưu mã hóa ngoài VM | OAuth Google ở trạng thái **Production** (đã publish, không giới hạn 100 test users) |

Biến môi trường mẫu nằm trong `.env.example`. Bí mật của staging và production lưu trong **GitHub Actions Secrets** (theo từng environment), không bao giờ commit vào repo.

## OAuth Google, tên miền staging và bí mật môi trường (`T-190`)

Do TV1 quản lý. Ai cần thêm test user hoặc lấy client local thì nhắn TV1.

**Google Cloud.** Project `ud-nexus-dev` dùng chung cho máy cá nhân và staging, màn hình đồng ý ở chế độ **Testing** (External; Data Access khai 3 scope không nhạy cảm `openid`, `userinfo.email`, `userinfo.profile` nên không phải chờ Google xác minh; tối đa 100 test user gồm 5 thành viên và tài khoản test). Production sẽ có project riêng, publish ở `T-114`, vì trạng thái publish tính theo project.

| OAuth client (Web application) | Authorized JavaScript origin | Authorized redirect URI | Bí mật đặt ở |
|---|---|---|---|
| `UD_NEXUS local` | `http://localhost:3000` | `http://localhost:3000/api/v1/auth/oidc/google/callback` | `.env` của từng người (không commit) |
| `UD_NEXUS staging` | `https://staging.danangtoiiu.live` | `https://staging.danangtoiiu.live/api/v1/auth/oidc/google/callback` | GitHub Environment `staging` |

Redirect URI theo API-02 (`/api/v1/auth/oidc/{provider}/callback`). Đổi đường dẫn này thì phải sửa cả hai client. Google chỉ hiện client secret mới **một lần** khi tạo; lưu ngay vào trình quản lý mật khẩu. Lộ secret thì tạo secret mới trong client, cập nhật nơi lưu rồi xóa secret cũ.

**Cloudflare.** Tên miền `danangtoiiu.live` dùng nameserver Cloudflare (gói Free). Staging chỉ cần một hostname `staging.danangtoiiu.live`: Web và Realtime chung origin, Realtime đi qua đường `/socket.io/`. Tunnel `ud-nexus-staging` đã tạo (token ở bảng dưới); hai Public hostname trỏ vào container Web và Realtime được thêm khi dựng máy Ubuntu (mục [Dựng máy Staging và tự triển khai](#dựng-máy-staging-và-tự-triển-khai-t-048)).

**GitHub Environment `staging`** (chỉ nhánh `develop` được triển khai):

| Tên | Loại | Nội dung |
|---|---|---|
| `GOOGLE_CLIENT_ID` | Secret | Client ID của `UD_NEXUS staging` |
| `GOOGLE_CLIENT_SECRET` | Secret | Client secret của `UD_NEXUS staging` |
| `CLOUDFLARE_TUNNEL_TOKEN` | Secret | Token chạy `cloudflared` cho tunnel `ud-nexus-staging` |
| `POSTGRES_PASSWORD` | Secret | Mật khẩu PostgreSQL của staging, sinh ngẫu nhiên một lần bằng `openssl rand -hex 32` (không dùng `-base64`: ký tự `/ + =` làm hỏng `DATABASE_URL`), không đổi sau lần triển khai đầu (`T-048`) |
| `MINIO_ROOT_PASSWORD` | Secret | Mật khẩu gốc MinIO của staging, sinh như trên (`openssl rand -hex 32`), ít nhất 8 ký tự (`T-048`) |
| `WEB_ORIGIN` | Variable | `https://staging.danangtoiiu.live` |
| `SEED_DEMO_ACCOUNTS` | Variable | Không bắt buộc. Để trống hoặc `false`: staging chỉ có danh mục trường và tên miền (`T-048`) |

Kiểm tra nhanh một client mà không cần code: mở `https://accounts.google.com/o/oauth2/v2/auth?response_type=code&scope=openid%20email%20profile&client_id=<CLIENT_ID>&redirect_uri=<REDIRECT_URI>`. Redirect URI đúng thì Google chuyển sang trang đăng nhập; sai thì báo `redirect_uri_mismatch`; tài khoản không có trong danh sách test user thì bị chặn.

## Hạ tầng triển khai

Hệ thống có 3 tiến trình chạy liên tục (Web, Realtime với WebSocket, Worker với hàng đợi), nên **không dùng hosting serverless** kiểu Vercel mà đóng gói 100% bằng **Docker Compose** để chuyển môi trường nhanh, không phụ thuộc cloud bên thứ ba:

- **Staging — Máy chủ Ubuntu tự dựng (TV1 · Tech Lead: tên miền, OAuth và bí mật môi trường chuẩn bị ở Tuần 1 (`T-190`), dựng máy chủ và tự triển khai ở Tuần 2 (`T-048`)):**
  - Phần cứng: laptop/máy chủ Ubuntu 24.04 LTS (**4 nhân / 8 luồng, 8 GB RAM + 4 GB Swap, SSD 240 GB, cắm cáp mạng LAN**).
  - Tinh chỉnh chạy 24/7: tắt GUI (`multi-user.target`) để giải phóng RAM, tắt sleep khi gập nắp (`HandleLidSwitch=ignore`), bật chế độ bảo vệ pin BIOS (*Primarily AC Use*).
  - Truy cập & bảo mật: đưa Staging ra HTTPS + WebSocket qua **Cloudflare Tunnel (`cloudflared`)** (không mở port router, không cần IP tĩnh); SSH quản trị từ xa qua **Tailscale**.
- **Production — Máy chủ / VM của ĐHĐN (TV1 điều phối tiếp nhận & triển khai, `T-114`):**
  - Chạy đúng cùng bộ Docker Compose (`web`, `realtime`, `worker`, `postgres`, `redis`, `minio`, `clamav` bật `ConcurrentDatabaseReload no` trong `clamd.conf` kèm `mem_limit` để tránh tăng gấp đôi RAM ~2,5–3 GB khi nạp lại chữ ký trên máy 8 GB) trên **VM Ubuntu 24.04 LTS do Trung tâm CNTT ĐHĐN cấp** (tối thiểu **4 vCPU, 8 GB RAM, ≥ 100 GB SSD**), tách độc lập hoàn toàn với Staging.
  - Reverse Proxy & SSL: chạy sau Nginx/HAProxy/Firewall sẵn có của ĐHĐN, yêu cầu bật WebSocket Upgrade cho `/socket.io/`. Cùng một origin: đường `/socket.io/` vào Realtime (cổng 4001), mọi đường còn lại vào Web (cổng 3000). Khi cần tự cấp SSL trên VM thì thêm Caddy thành profile tùy chọn (`--profile proxy`) ở `T-114`; profile này chưa có trong `docker-compose.yml`.
  - Kết nối từ proxy vào VM: `docker-compose.yml` chỉ publish Web và Realtime ở `127.0.0.1`. Nếu proxy ĐHĐN nằm ở máy khác, compose production phải publish hai cổng này trên **IP nội bộ** của VM (không dùng `0.0.0.0`) và chỉ cho IP của proxy kết nối. Lưu ý cổng do Docker publish đi vòng qua `ufw`, nên giới hạn bằng địa chỉ bind và tường lửa của ĐHĐN, không dựa vào `ufw`. Postgres, Redis, MinIO không publish ra ngoài; MinIO build từ mã nguồn đã ngừng cập nhật (ADR-10) nên càng phải giữ trong mạng Docker.
  - `WEB_ORIGIN` là địa chỉ HTTPS công khai (ví dụ `https://nexus.udn.vn`) và là biến bắt buộc trong compose production, như compose staging. Cookie `Secure` và redirect URI OIDC đều lấy từ biến này, không đọc header `Host` hay `X-Forwarded-Proto`, nên chạy sau proxy chấm dứt TLS vẫn đúng.
  - **IP client sau proxy:** Next.js route handler và Socket.IO **không có** cài đặt `trust proxy` như Express. Sau proxy, IP kết nối luôn là IP của proxy: giới hạn theo IP (đăng nhập 10/phút/IP, nhập mã mời 30/giờ/IP) sẽ chặn chung cả trường. Ngược lại, lấy phần tử đầu của `X-Forwarded-For` thì người dùng tự đặt header là giả được IP. Vì vậy mọi nơi cần IP (giới hạn tần suất, `audit_logs.ip_address`) gọi một hàm dùng chung trong `packages/core` (làm ở `T-022`): đọc `X-Forwarded-For` từ phải sang và bỏ đúng số lớp proxy tin cậy, số lớp lấy từ biến môi trường; không có proxy tin cậy thì không đọc header. Staging qua Cloudflare Tunnel: số lớp proxy khác production, hoặc đọc `CF-Connecting-IP`.
- **Lưu trữ tệp (S3-compatible):** dùng **MinIO** nội bộ trong Docker Compose (nói chuẩn S3 API qua biến `S3_ENDPOINT`), giúp chạy 0 đồng trên Staging lẫn hạ tầng ĐHĐN và chuyển sang Cloudflare R2/S3 bất kỳ lúc nào mà không sửa code.
- **Email giao dịch (Transactional Email):** dùng SMTP chính thức ĐHĐN hoặc dịch vụ chuyên dụng (Resend / AWS SES / Postmark) đã cấu hình đủ bản ghi DNS **SPF, DKIM, DMARC** để thư mời Giám khảo, Cố vấn, BTC và thông báo kết quả không rơi vào Spam.
  - Local Dev và CI gửi mọi thư (gồm mã OTP xác minh email trường, `T-020`) vào **Mailpit**: xem thư ở cổng `8025`, test tích hợp đọc mã qua API của Mailpit. Mailer dùng chung cấu hình `SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM`; staging và production chỉ đổi biến môi trường sang nhà cung cấp thật (`T-044`).

### Checklist đề xuất & tiếp nhận máy chủ ĐHĐN (TV1 phụ trách)

- [ ] **VM Linux:** Ubuntu 24.04 LTS, tối thiểu 4 vCPU, 8 GB RAM, ≥ 100 GB SSD, cài Docker Engine + Docker Compose plugin.
- [ ] **Tên miền & Reverse Proxy:** cấp subdomain (ví dụ `nexus.udn.vn`), cấu hình HTTPS và bắt buộc mở **`Upgrade` / `Connection` WebSocket** cho đường dẫn `/socket.io/`, truyền `X-Forwarded-For`.
- [ ] **Proxy kết nối vào VM:** hỏi proxy nằm trên chính VM hay máy khác, và IP của proxy. Proxy ở máy khác thì mở cổng 3000 (Web) và 4001 (Realtime) trên IP nội bộ của VM, chỉ cho IP của proxy.
- [ ] **Số lớp proxy và `X-Forwarded-For`:** hỏi có bao nhiêu lớp proxy/load balancer trước VM, và mỗi lớp **nối thêm** IP vào `X-Forwarded-For` hay **ghi đè** header. Hai thông tin này quyết định cấu hình số proxy tin cậy của hàm đọc IP client.
- [ ] **Tường lửa chiều ra (Outbound HTTPS):** cho phép VM gọi ra Google OIDC (`accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com`), kiểm tra liên kết công khai (`QT8`: Google Drive/Docs, Figma, GitHub…) và cổng gửi email.
- [ ] **Lấy image:** nên build image trên GitHub Actions, đẩy lên GitHub Container Registry, VM chỉ cần ra được `ghcr.io` để pull. Nếu buộc phải build trên VM thì VM còn phải ra được `github.com` và `proxy.golang.org` (build MinIO), `registry.npmjs.org` (pnpm) và `deb.debian.org` (stage `migrate` cài `openssl`). Tường lửa trường thường chặn các địa chỉ này.
- [ ] **OAuth Google Production:** project riêng, màn hình đồng ý ở trạng thái Production với authorized domain `udn.vn` và redirect URI `https://<subdomain>/api/v1/auth/oidc/google/callback`. Nếu Google yêu cầu xác minh quyền sở hữu tên miền (Google Search Console) thì chỉ Trung tâm CNTT ĐHĐN làm được, nên hỏi ngay khi đề xuất máy chủ.
- [ ] **Sao lưu ngoài VM:** có thư mục NAS / kho lưu trữ ngoài VM (hoặc bucket S3/R2) để đẩy bản sao lưu `pg_dump` mã hóa hằng đêm.

Lý do chọn và các phương án khác: xem [06 · Tradeoff](06-tradeoff.md).

## Dựng máy Staging và tự triển khai (`T-048`)

Mỗi commit mới trên `develop` chạy workflow `deploy-staging` (`.github/workflows/deploy-staging.yml`) trên **GitHub Actions self-hosted runner đặt ngay trên máy Staging**. Runner tự kết nối ra GitHub nên không phải mở SSH ra Internet hay lưu khóa SSH trong GitHub. Các bước:

1. Kiểm tra cấu hình Compose, phiên bản Compose (≥ 5.1) và `POSTGRES_PASSWORD` (chỉ ký tự an toàn trong URL). Sai ở đâu thì dừng ở đây và nêu tên biến hoặc phiên bản.
2. Sao lưu CSDL bằng `pg_dump` vào `~/ud-nexus-backups` của người dùng chạy runner (giữ 14 bản gần nhất).
3. Build image từ đúng commit.
4. `docker compose up -d --wait`: service `migrate` áp migration và seed danh mục trước, rồi mới thay `web`, `realtime`, `worker`, sau cùng là `cloudflared`. Migration lỗi thì app cũ vẫn chạy và job báo đỏ kèm log.
5. Gọi `WEB_ORIGIN` qua Cloudflare Tunnel để chắc staging trả lời từ Internet.

Cấu hình staging nằm ở `docker-compose.staging.yml`, ghép đè lên `docker-compose.yml`:

- Không publish cổng nào ra máy chủ.
- `WEB_ORIGIN` HTTPS, client OAuth Google của staging, tắt đăng nhập dev.
- Thư vẫn vào Mailpit (không gửi ra ngoài) cho tới `T-044`.
- Volume tách riêng theo project `ud-nexus-staging`.

### Việc làm một lần trên máy (TV1)

Các bước dưới đây chạy trên máy Ubuntu 24.04 bằng tài khoản quản trị. Chỉ làm một lần.

1. **Chạy 24/7.**
   - Tắt giao diện đồ họa: `sudo systemctl set-default multi-user.target`.
   - Không ngủ khi gập nắp: trong `/etc/systemd/logind.conf` đặt `HandleLidSwitch=ignore` và `HandleLidSwitchExternalPower=ignore`, rồi `sudo systemctl restart systemd-logind`.
   - Tắt hẳn chế độ ngủ: `sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target`.
   - BIOS: bật chế độ bảo vệ pin (*Primarily AC Use*). Cắm cáp LAN.
   - Swap 4 GB:
     ```bash
     sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
     echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
     ```
2. **Docker.** Cài Docker Engine và Compose plugin từ kho apt chính thức của Docker (cần Compose ≥ 5.1, bản CI `compose-smoke` đã kiểm; bản cũ hơn có thể coi `minio-init` và `migrate` thoát mã 0 là lỗi khi chạy `up --wait`, và workflow sẽ dừng ngay nếu gặp bản cũ). Kiểm tra bằng `docker compose version`. Bật khởi động cùng máy: `sudo systemctl enable --now docker`.
3. **Tailscale (SSH quản trị).** `curl -fsSL https://tailscale.com/install.sh | sh`, rồi `sudo tailscale up --ssh`. Từ đó SSH bằng tên máy trong tailnet; không mở cổng 22 trên router.
4. **Runner GitHub Actions.**
   - Tạo người dùng riêng: `sudo adduser --disabled-password deploy && sudo usermod -aG docker deploy`.
   - Vào GitHub: *Settings → Actions → Runners → New self-hosted runner* (Linux x64). Chạy các lệnh tải và `./config.sh` dưới quyền `deploy`, thêm nhãn `staging`.
   - Cài thành dịch vụ: `sudo ./svc.sh install deploy && sudo ./svc.sh start`.
   - Runner chỉ nhận job có nhãn `staging`. Các workflow CI khác vẫn chạy trên `ubuntu-latest`.
5. **GitHub Environment `staging`.**
   - Thêm hai bí mật `POSTGRES_PASSWORD` và `MINIO_ROOT_PASSWORD` (bảng ở mục OAuth phía trên).
   - Giữ quy tắc *Deployment branches* chỉ cho `develop`.
6. **Cloudflare Tunnel `ud-nexus-staging`.** Trong *Zero Trust → Networks → Tunnels → Public hostnames*, thêm theo đúng thứ tự (quy tắc có path đứng trước):

   | Hostname | Path | Service |
   |---|---|---|
   | `staging.danangtoiiu.live` | `socket.io` | `http://realtime:4001` |
   | `staging.danangtoiiu.live` | (trống) | `http://web:3000` |

   `cloudflared` chạy trong cùng mạng Compose nên gọi được tên service. WebSocket đi qua tunnel mặc định.
7. **Lần triển khai đầu.** Chạy tay workflow: *Actions → deploy-staging → Run workflow* (nhánh `develop`). Sau đó mở `https://staging.danangtoiiu.live` và đăng nhập bằng tài khoản Google nằm trong danh sách test user.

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
  - `db-migrate`: PostgreSQL 17 dạng service container; áp migration, kiểm tra `schema.prisma` khớp CSDL, seed hai lần và chạy `test:integration` của gói `db`. Khi có test tích hợp cần Redis hoặc Mailpit, thêm service tương ứng vào job này.
  - `compose-smoke`: build image và dựng toàn bộ stack Docker Compose (`pnpm test:compose`, `T-009`).
- Workflow `deploy-staging` tự triển khai mỗi commit mới trên `develop` lên Staging (mục [Dựng máy Staging và tự triển khai](#dựng-máy-staging-và-tự-triển-khai-t-048)).
- Workflow `plan-check` kiểm tra `plan.json`, `02-tasks.md` và bộ tài liệu/sheet thiết kế khi PR sửa thư mục `docs/project`, `docs/design`, `scripts/project` hoặc `scripts/design`.
- Workflow `pr-gate` kiểm tra mọi PR vào `develop` và `main`: bắt buộc đúng chuẩn tên nhánh, đầy đủ PR body + `Closes #<issue>` + `**Task:** T-xxx` + **ảnh chụp minh chứng** (`pr-body-and-image`), đồng thời tự gắn Tuyền (`@lacachua`) và Ngọc (`@hmngoc476`) review mọi PR, chỉ tính review của 3 người này cùng Phú (`@cat1454`), và yêu cầu Phú approve chốt với PR của thành viên (`pr-cross-review`).
- Production chỉ triển khai từ tag, có người trực trong 1 giờ sau triển khai. **Không triển khai production trong ngày có Phiên ghép đội** (thứ Tư, Chủ nhật và 3 tối trước hạn chốt).

### E2E và artifacts trong CI (T-043)

Sau các bước build/test hiện có, `build-test` chạy `pnpm --filter @ud-nexus/web --fail-if-no-match exec playwright install --with-deps chromium`, rồi `pnpm test:e2e`. GitHub Actions đặt `CI=true`: Playwright dùng bản production vừa được `pnpm build` tạo, không build lần hai. Launcher `apps/web/e2e/start-server.mjs` chép static/public vào output standalone và mở server riêng trên `127.0.0.1:3100`; không dùng lại server cũ.

E2E gồm smoke và axe ở hai viewport, kèm ca đối chứng. Test thất bại sau retry trả exit khác 0, làm job `build-test` thất bại; không `continue-on-error`, không bỏ test. Bước `actions/upload-artifact@v4` chạy khi job chưa bị hủy (`!cancelled()`), kể cả khi bước trước thất bại, lưu `apps/web/playwright-report/` và `apps/web/test-results/` trong artifact `playwright-report` giữ 7 ngày. Không có file thì bỏ qua upload; không upload cookie, token hoặc storage state.

Tích hợp vào check `build-test` sẵn có để giữ nguyên ba job/check `build-test`, `db-migrate`, `compose-smoke`, cùng trigger, quyền và concurrency. Không thêm workflow trùng hoặc thay branch protection. E2E trang chủ không cần DB/Redis/OAuth; E2E nghiệp vụ sau phải dùng dữ liệu và dịch vụ thử nghiệm riêng, đăng nhập giả lập. Axe không thay thế kiểm tra WCAG thủ công.

## Migration cơ sở dữ liệu

- Mọi thay đổi schema đi qua `prisma migrate`; không sửa tay trên production.
- Thay đổi phá vỡ tương thích theo kiểu **mở rộng → chuyển dữ liệu → thu hẹp** trong 2 lần phát hành (ví dụ thêm cột mới, chép dữ liệu, rồi mới xóa cột cũ ở lần sau).
- Chạy migration trên bản sao dữ liệu staging trước khi lên production.

## Sao lưu và khôi phục

- `pg_dump` hằng đêm, giữ 14 bản, lưu ra kho lưu trữ ngoài VPS và được mã hóa.
- Trước mỗi lần triển khai production: sao lưu thủ công.
- **Diễn tập khôi phục ít nhất 1 lần trước demo** (task T-113) và ghi lại thời gian khôi phục.

## Giám sát

- `GET /api/v1/health/live` và `GET /api/v1/health/ready` trên Web (kèm rewrite `/api/health/*` tương thích cấu hình giám sát; tiến trình Realtime và Worker mở `/health/live` và `/health/ready` trên cổng nội bộ khớp `API-130`, `API-131`); Docker tự khởi động lại tiến trình không khỏe.
- Log có cấu trúc kèm Correlation ID (task `T-082`); định danh người dùng trong log đã ẩn danh hóa.
- Một dịch vụ kiểm tra uptime gọi `/api/v1/health/ready` mỗi phút và báo vào nhóm chat khi lỗi.
- **Theo dõi lỗi runtime & Dead-letter:** tích hợp Sentry (hoặc GlitchTip tự host) bắt ngoại lệ phía Web/Realtime/Worker; cảnh báo nhóm vận hành khi bảng `outbox_events` có bản ghi rơi vào `FAILED` sau 10 lần thử lại.

## Phát hành

| Bản | Khi nào | Nội dung | Điều kiện |
|---|---|---|---|
| `v0.1.0` – MVP | 21/12/2026 trên staging | Luồng cuộc thi lõi | Đạt cổng Milestone 2 |
| `v0.x` | Mỗi cuối tuần trên staging | Kết quả của tuần | CI xanh |
| `v0.9.0` | 04/01/2027 trên production | Đủ 64 chức năng (gồm NCKH & Lab-to-Market) | Đạt cổng Milestone 3 |
| `v1.0.0` | 07/01/2027 (đóng băng tính năng) | Bản phát hành v1.0 sẵn sàng thí điểm ĐHĐN | Đạt kiểm thử chấp nhận; sau mốc này chỉ sửa lỗi |

Mỗi bản phát hành có ghi chú trong `CHANGELOG.md` và GitHub Release.

### Quay lại bản cũ

1. Triển khai lại tag trước đó (image Docker được gắn tag theo phiên bản).
2. Nếu bản mới có migration: chỉ quay lại khi migration theo kiểu mở rộng (không xóa dữ liệu). Nếu đã xóa cột thì khôi phục từ bản sao lưu ngay trước lúc triển khai.
3. Ghi biên bản sự cố ngắn vào một issue nhãn `bug`.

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
