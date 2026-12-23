# UD_NEXUS

**Hệ sinh thái Đổi mới Sáng tạo & Nghiên cứu Liên trường ĐHĐN**

## Giới thiệu
**UD_NEXUS** là nền tảng web tích hợp toàn diện nhằm tập trung hóa quy trình tổ chức các cuộc thi đổi mới sáng tạo trong toàn hệ thống Đại học Đà Nẵng (Bách khoa, Kinh tế, VKU, Sư phạm Kỹ thuật, Sư phạm, Ngoại ngữ, Y Dược, VNUK, Phân hiệu Kon Tum...), đồng thời hỗ trợ sinh viên liên trường ghép đội đa ngành thông qua hai cơ chế tương tác chuyên biệt:
- **Phiên ghép đội ẩn danh theo độ phân kỳ tư duy (Blind Divergence Drop — 12 phút)**: hai kiểu phòng — *1 vs 1* cho hai sinh viên chưa có đội, và *Đội vs 1 ứng viên* cho đội đang tìm thêm thành viên (Trưởng nhóm quyết định nhận ứng viên)
- **Bảng tin ý tưởng ẩn danh (Anonymous Idea Feed)**: sau khi có bình luận, chủ bài hoặc người bình luận gửi yêu cầu *Kết nối*, bên kia chấp nhận thì mở kênh nhắn tin ẩn danh 72 giờ; mỗi bên có thể chọn *Xem danh tính* bất kỳ lúc nào (hạn chót 24 giờ sau khi kênh hết hạn), cả hai cùng chọn thì thấy danh tính nhau ngay

Phiên bản 1.0 **không sử dụng AI/LLM**: lọc nhận định, ghép phòng và câu hỏi gợi mở đều chạy theo quy tắc xác định.

Luồng NCKH hỗ trợ nhóm liên trường lập đề tài, xin GVHD xác nhận, xét duyệt, nộp tổng kết và nghiệm thu. Lab-to-Market tạo hồ sơ mới từ đề tài hoặc dự án thi, giữ liên kết nguồn và quyền truy cập riêng.

## Tài liệu Đặc tả
- Đặc tả yêu cầu hệ thống v1.1 (7 mục chuẩn hóa, `QT1–QT17`, 49 chức năng Cơ bản + 16 chức năng Nâng cao = 65 chức năng, 34 nhóm thực thể dữ liệu, bảng tham số vận hành mặc định): [`UD_NEXUS_Dac-ta-de-tai.xlsx`](./UD_NEXUS_Dac-ta-de-tai.xlsx)
- Cột **Mức** (Cơ bản / Nâng cao) chỉ độ phức tạp kỹ thuật; cột **Giai đoạn** (Thí điểm / v1.0) chỉ thời điểm phát hành. Giai đoạn Thí điểm gồm 42 chức năng (có 8 chức năng Nâng cao: N01–N04, N08, N14–N16); 23 chức năng còn lại thuộc v1.0.

## Quản lý dự án
Kế hoạch triển khai v1.0 tới **mốc bàn giao 09/01/2027** (4 milestone, 194 task ≤ 4 giờ, phân công TV1–TV5, phương pháp, triển khai, tradeoff) nằm trong [`docs/project/`](./docs/project/README.md). Tài liệu thiết kế Milestone 1 (phân tích yêu cầu, 169 API, 57 bảng CSDL, break tasks, 47 màn hình UI, wireframe, design system) nằm trong [`docs/design/`](./docs/design/README.md). Milestone và task được đồng bộ lên GitHub Issues và GitHub Project bằng `node scripts/project/plan.mjs sync` — xem [hướng dẫn](./docs/project/07-github.md).

## Bộ công nghệ dự kiến
Monorepo gồm ba tiến trình dùng chung tầng dịch vụ nghiệp vụ và Prisma ORM:
- **Web**: Next.js (App Router), TypeScript, Tailwind CSS; REST API kiểm tra bằng Zod và tài liệu OpenAPI/Swagger
- **Realtime**: dịch vụ Node.js Socket.IO (WebSocket) riêng, dùng Redis adapter, cho Phiên ghép đội ẩn danh
- **Worker**: BullMQ cho hẹn giờ công bố, hết hạn tự động (kênh trao đổi, kênh kết nối) và thông báo (mẫu Outbox)
- **Dữ liệu**: PostgreSQL ở mọi môi trường (không dùng SQLite), Redis
- **Tiện ích**: ExcelJS, Docker Compose, GitHub Actions CI, k6/Artillery cho kiểm thử tải

## Chạy mã nguồn

### Cài đặt lần đầu

Làm lần lượt 7 bước dưới đây để chạy Web, Realtime và Worker trên máy mình. Khi đã cài sẵn công cụ ở bước 1, phần còn lại mất khoảng 15 phút. Phần lớn thời gian là tải image và build MinIO, chỉ mất ở lần đầu.

Các lệnh dùng chung cho PowerShell và bash, trừ chỗ ghi riêng. Nếu PowerShell chặn `pnpm.ps1`, gõ `pnpm.cmd` thay `pnpm`.

**1. Cài công cụ**

| Công cụ | Phiên bản | Kiểm tra |
|---|---|---|
| Git | bản bất kỳ còn hỗ trợ | `git --version` |
| Node.js | 22.18 trở lên, nhóm dùng 22.20.0 theo `.nvmrc` | `node -v` |
| pnpm | 11.8.0 theo `packageManager`, bật bằng `corepack enable` | `pnpm -v` |
| Docker Desktop hoặc Docker Engine | có Compose v2, đang chạy | `docker compose version` |

Trên Windows, chạy `corepack enable` trong PowerShell mở bằng quyền quản trị nếu Node.js nằm trong `C:\Program Files`.

**2. Tải mã nguồn và cài gói**

```bash
git clone https://github.com/cat1454/UD_NEXUS.git
cd UD_NEXUS
git switch develop
pnpm install
```

**3. Tạo tệp `.env`**

```powershell
Copy-Item .env.example .env   # PowerShell
```

```bash
cp .env.example .env          # bash
```

Giá trị mẫu đủ để chạy trên máy cá nhân, không cần xin khóa nào. Nếu máy đã có chương trình dùng cổng 5432, 6379, 9000, 9001, 1025 hoặc 8025, đổi cổng trong `.env` trước khi sang bước 4 theo [bảng đổi cổng](#chạy-bằng-docker-compose).

**4. Bật hạ tầng**

```bash
docker compose up -d postgres redis minio minio-init mailpit
docker compose ps -a
```

Đợi đến khi `postgres`, `redis`, `minio`, `mailpit` báo `healthy`. `minio-init` báo `Exited (0)` là đúng vì dịch vụ này chỉ tạo bucket rồi thoát.

**5. Tạo bảng và dữ liệu mẫu**

```bash
pnpm --filter @ud-nexus/db db:generate         # sinh Prisma Client, thiếu bước này thì seed lỗi
pnpm --filter @ud-nexus/db db:migrate:deploy
pnpm --filter @ud-nexus/db db:seed
```

Lệnh cuối in `Seed xong: 9 trường, 16 tên miền, 11 tài khoản mẫu.`

**6. Chạy ứng dụng**

```bash
pnpm dev
```

Giữ cửa sổ này mở, nhấn `Ctrl+C` để dừng. Mở ba địa chỉ sau, cả ba phải trả `"status":"ok"`:

- Web: http://localhost:3000/api/v1/health/ready
- Realtime: http://localhost:4001/health/ready
- Worker: http://localhost:4002/health/ready

Sau đó mở http://localhost:3000 để xem trang chủ. Lần mở đầu của mỗi trang chậm hơn vì Next.js biên dịch khi cần.

**7. Đăng nhập bằng tài khoản mẫu**

Trang `/login` chỉ có nút Google và cần client ID riêng. Trên máy cá nhân, dùng đăng nhập giả lập: mở http://localhost:3000, nhấn `F12`, dán đoạn sau vào tab **Console** và đổi `sv-dut` thành tài khoản cần dùng.

```js
fetch("/api/v1/auth/dev-login", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ account: "sv-dut" }),
})
  .then((response) => response.json())
  .then((session) => location.assign(session.redirectTo));
```

| Tài khoản | Dùng để thử |
|---|---|
| `admin` | Quản trị viên |
| `btc` | Ban tổ chức |
| `giam-khao` | Giám khảo |
| `co-van` | Cố vấn |
| `sv-dut`, `sv-vku` | Sinh viên Bách khoa, sinh viên Việt - Hàn |
| `sv-otp` | Sinh viên dùng email cá nhân, đã xác minh email trường bằng OTP |
| `sv-xac-minh-thu-cong` | Sinh viên được xác minh thủ công |
| `sv-chua-xac-minh` | Sinh viên chưa xác minh |
| `sv-han-che-an-danh` | Sinh viên bị hạn chế tính năng ẩn danh |
| `sv-bi-khoa` | Sinh viên bị khóa tài khoản |

Tài khoản chưa chấp thuận điều khoản sẽ được đưa tới bước chấp thuận trước. Đăng nhập xong mà tên tài khoản hiện ở góc trên là máy đã chạy đúng.

**Thêm dữ liệu demo (không bắt buộc).** Chạy sau bước 5. Lệnh dựng cuộc thi ở mọi trạng thái, đội, bài nộp, phiếu chấm, kết quả, bài đăng và phiên ghép đội, rồi in mã mời và đường dẫn để thử. Chạy lại được, không nhân bản dữ liệu.

```powershell
$env:ALLOW_DEMO_SEED='true'; pnpm --filter @ud-nexus/db db:seed:demo; Remove-Item Env:ALLOW_DEMO_SEED
```

```bash
ALLOW_DEMO_SEED=true pnpm --filter @ud-nexus/db db:seed:demo
```

**Những lần sau**, chỉ cần `docker compose up -d postgres redis minio minio-init mailpit` rồi `pnpm dev`. Sau khi kéo mã mới, chạy lại `pnpm install`, `db:generate` và `db:migrate:deploy`.

#### Lỗi thường gặp

| Dấu hiệu | Cách xử lý |
|---|---|
| `pnpm install` báo sai phiên bản Node | Chuyển sang bản trong `.nvmrc`, mở lại terminal rồi chạy lại |
| `ERR_MODULE_NOT_FOUND` có `src/generated/prisma/client` khi seed | Chạy `pnpm --filter @ud-nexus/db db:generate` rồi seed lại |
| Compose báo `Thiếu POSTGRES_PASSWORD trong .env` hoặc tên biến khác | Làm lại bước 3, kiểm tra `.env` nằm ở gốc repo |
| Compose báo cổng đã được dùng | Đổi cổng và URL đi kèm trong `.env` theo [bảng đổi cổng](#chạy-bằng-docker-compose) |
| Migration báo sai mật khẩu dù `.env` đúng | Thường do PostgreSQL cài sẵn trên máy cũng giữ cổng 5432. Đổi `POSTGRES_PORT` và cổng trong `DATABASE_URL`, rồi chạy lại bước 4. Nếu vừa đổi `POSTGRES_PASSWORD`, xem mục **Đổi mật khẩu mà giữ dữ liệu** |
| `pnpm dev` báo cổng 3000, 4001 hoặc 4002 đang dùng | Dừng bản đang chạy. Nếu là app trong Compose, chạy `docker compose stop web realtime worker` |
| `health/ready` không trả `ok` | Xem trường `db` hoặc `redis` trong phản hồi, rồi kiểm tra dịch vụ đó bằng `docker compose ps` |
| `dev-login` trả 404 | Mở Web bằng `localhost`, không dùng IP của máy. Giữ `WEB_ORIGIN=http://localhost:3000`, và chạy `db:seed` nếu chưa có tài khoản mẫu |

### Lệnh thường dùng

```bash
pnpm dev          # web :3000, realtime :4001, worker (health) :4002
pnpm lint         # ESLint có kiểm tra theo kiểu, quy tắc a11y ở mức lỗi
pnpm typecheck    # TypeScript strict cho mọi gói (gói db chạy thêm prisma validate)
pnpm test         # Vitest
pnpm build
pnpm format       # Prettier
```

| Thư mục | Vai trò |
|---|---|
| `apps/web` | Next.js App Router: giao diện và REST API |
| `apps/realtime` | Socket.IO cho Phiên ghép đội, kênh kết nối, thông báo |
| `apps/worker` | BullMQ: hẹn giờ công bố, hết hạn tự động, Outbox |
| `packages/core` | Quy tắc nghiệp vụ dạng hàm thuần, dùng chung cho cả 3 tiến trình |
| `packages/db` | Prisma schema, migration và client |
| `packages/tsconfig`, `packages/eslint-config` | Cấu hình TypeScript và ESLint dùng chung |

Gói nội bộ xuất thẳng mã nguồn TypeScript, không cần build trước khi chạy `pnpm dev`. Lý do và các phiên bản đã chốt xem [ADR-19](./docs/project/06-tradeoff.md#adr-19--monorepo-gói-nội-bộ-xuất-mã-nguồn-ts-và-các-phiên-bản-đã-chốt).

### E2E và kiểm tra tiếp cận (T-043)

Chạy từ gốc repository sau khi cài dependencies:

```bash
pnpm --filter @ud-nexus/web --fail-if-no-match exec playwright install chromium
pnpm test:e2e                           # toàn bộ E2E, cả ba khung
pnpm test:e2e smoke.spec.ts             # riêng smoke
pnpm test:e2e accessibility.spec.ts     # riêng axe và ca đối chứng
pnpm test:e2e:ui                        # Playwright UI mode
pnpm test:e2e:report                    # mở HTML report gần nhất
```

Trên Linux thiếu thư viện hệ thống, dùng `playwright install --with-deps chromium` trong lệnh cài browser ở trên. Trên PowerShell chặn `pnpm.ps1`, dùng `pnpm.cmd` thay `pnpm`.

Playwright dùng cấu hình `apps/web/playwright.config.ts`, chạy Chromium ở 375×812 (cảm ứng), 1024×768 (máy tính bảng cảm ứng) và 1280×800. Mỗi lần khởi chạy E2E local tự build Web qua Turbo (gồm sinh Prisma Client), rồi chạy standalone server; không cần chạy `pnpm build` trước. Server chỉ lắng nghe `127.0.0.1`, mặc định cổng **3100**, không dùng lại server đang mở. Đổi cổng bằng `$env:E2E_PORT='3101'` trong PowerShell hoặc `E2E_PORT=3101 pnpm test:e2e` trong shell POSIX; cổng phải là số nguyên 1–65535. Xóa biến PowerShell bằng `Remove-Item Env:E2E_PORT` khi xong. Không đặt `CI=true` để bỏ qua build local: chế độ CI yêu cầu job đã tạo build trước đó.

- Báo cổng đang dùng: dừng đúng server của mình hoặc chọn cổng trống; không bật reuse để chạy nhầm bản Web.
- Báo thiếu browser: chạy lại lệnh cài Chromium đúng phiên bản dependencies. Thiếu `server.js`/static assets: kiểm tra lỗi build và chạy lại `pnpm test:e2e`; không dùng `next start` cho output standalone.
- Lỗi khóa `.next` khi build: dừng tiến trình Next đang dùng cùng thư mục rồi chạy lại; cổng khác không tạo thư mục build riêng.
- CI chia E2E thành 3 phần chạy song song. Tải báo cáo từng phần từ `playwright-report-1`, `playwright-report-2` và `playwright-report-3` trong 7 ngày. Chạy riêng phần đầu bằng `pnpm test:e2e --shard=1/3`.
- Báo cáo ở `apps/web/playwright-report/index.html`; kết quả ở `apps/web/test-results/`, ảnh và trace giữ khi thất bại. Các thư mục này không đưa vào Git. Không lưu cookie, token hay storage state vào artifacts.

Axe kiểm tra tự động các rule WCAG 2.0/2.1/2.2 A/AA được hỗ trợ; **không chứng minh toàn bộ WCAG 2.2 AA**. Vẫn cần kiểm tra thủ công bàn phím, focus và trình đọc màn hình. Bộ hiện tại kiểm tra trang chủ, không tràn ngang và có HTML đối chứng cố ý sai để xác minh axe phát hiện lỗi. E2E nghiệp vụ sau phải dùng DB/Redis thử nghiệm độc lập và đăng nhập giả lập, không gọi OAuth thật hoặc môi trường staging/production.

### Chạy bằng Docker Compose

Phần này giải thích thêm về Compose và cách chạy cả ứng dụng trong Docker. Để chạy lần đầu, làm theo [Cài đặt lần đầu](#cài-đặt-lần-đầu). Mỗi thành viên chạy bộ dịch vụ riêng trên máy mình, dữ liệu nằm trong volume Docker cục bộ.

```bash
cp .env.example .env
# Đặt OTP_HMAC_SECRET trong .env trước khi chạy bản production, có thể sinh bằng openssl rand -hex 32
docker compose up --build                                       # hạ tầng + web, realtime, worker (bản build production)
docker compose up -d postgres redis minio minio-init mailpit    # chỉ hạ tầng, rồi chạy app bằng pnpm dev
docker compose down                                             # dừng, giữ nguyên dữ liệu
```

| Dịch vụ | Địa chỉ trên máy | Ghi chú |
|---|---|---|
| Web | http://localhost:3000 | |
| Realtime | http://localhost:4001/health/live | |
| Worker | http://localhost:4002/health/live | chỉ có health check |
| PostgreSQL 17 | `localhost:5432` | tài khoản theo `POSTGRES_*` trong `.env` |
| Redis 8 | `localhost:6379` | `noeviction` theo yêu cầu của BullMQ |
| MinIO (S3) | API `localhost:9000`, console http://localhost:9001 | bucket `S3_BUCKET` tự tạo khi khởi động |
| Mailpit | SMTP `localhost:1025`, hộp thư http://localhost:8025 | nhận mọi thư gửi đi khi dev, không giữ thư sau khi khởi động lại |

- Thiếu biến bắt buộc trong `.env` (ví dụ `POSTGRES_PASSWORD`, `MAIL_FROM`) thì Compose dừng trước khi tạo container và in tên biến cần đặt.
- `pnpm dev` tự nạp `.env` ở gốc repo cho Web, Realtime và Worker. Biến đặt trong shell (và `apps/web/.env*` với Web) được ưu tiên hơn. Khi app chạy trong Compose, `docker-compose.yml` dùng tên service cho `DATABASE_URL`, `REDIS_URL` và `SMTP_HOST`. `S3_ENDPOINT` mặc định là `http://minio:9000` trong container.
- Cổng chỉ mở trên `127.0.0.1`. Cổng nào đã bị chương trình khác chiếm thì đổi cả biến cổng lẫn URL đi kèm trong `.env`, nếu không `pnpm dev` sẽ kết nối nhầm sang dịch vụ đang giữ cổng mặc định:

  | Đổi biến | Sửa cùng lúc |
  |---|---|
  | `POSTGRES_PORT` | cổng trong `DATABASE_URL` |
  | `REDIS_PORT` | cổng trong `REDIS_URL` |
  | `MINIO_API_PORT` | cổng ứng dụng dùng cho MinIO cục bộ khi bỏ trống `S3_ENDPOINT` |
  | `SMTP_PORT` | không cần, Compose publish Mailpit đúng cổng này |

- Không chạy app trong Compose cùng lúc với `pnpm dev` vì trùng cổng 3000, 4001, 4002. Dừng riêng app bằng `docker compose stop web realtime worker`.
- `docker-compose.yml` chỉ dùng cho máy cá nhân. Không đưa mật khẩu mẫu và Mailpit lên staging hay production.
- MinIO build từ mã nguồn (`docker/minio/Dockerfile`) vì MinIO đã ngừng phát hành image Docker; lần `docker compose up` đầu tiên mất thêm khoảng 4 phút để build ([ADR-10](./docs/project/06-tradeoff.md#adr-10--docker-compose-tự-chủ-staging-ubuntu-tự-dựng--production-máy-chủ-đhđn--minio-s3-compatible)).

**Tạo bảng và dữ liệu mẫu.** Sau khi PostgreSQL chạy, áp migration rồi seed danh mục 9 trường, tên miền email ĐHĐN và 11 tài khoản mẫu (Admin, BTC, Giám khảo, Cố vấn, sinh viên ở các trạng thái xác minh). Các lệnh tự nạp `DATABASE_URL` từ `.env` ở gốc repo (biến đặt trong shell được ưu tiên). Chạy seed lại nhiều lần không sinh bản ghi trùng. Với `NODE_ENV=production`, seed chỉ ghi danh mục trường và tên miền.

```bash
pnpm --filter @ud-nexus/db db:generate         # sinh Prisma Client, cần chạy trước khi seed trên bản mới tải
pnpm --filter @ud-nexus/db db:migrate:deploy   # áp các migration đã có
pnpm --filter @ud-nexus/db db:seed             # danh mục ĐHĐN + tài khoản mẫu
pnpm --filter @ud-nexus/db db:migrate          # khi sửa prisma/schema/: tạo migration mới
pnpm --filter @ud-nexus/db test:integration    # migration, ràng buộc và seed trên một schema tạm
pnpm --filter @ud-nexus/worker test:integration # hàng đợi BullMQ trên Redis (cần REDIS_URL)
```

**Kiểm tra cấu hình Compose bằng test.** Hai bộ test nằm trong `scripts/docker/`:

```bash
pnpm test:compose:config   # vài giây: biến bắt buộc, cổng Mailpit, chỉ mở 127.0.0.1 (không tạo container)
pnpm test:compose          # thêm smoke test: build và dựng toàn bộ stack, kiểm tra HTTP, CSDL, bucket, gửi thư qua Mailpit
```

Luồng quét tệp dự thi dùng ClamAV nội bộ khi chạy Worker bằng Compose. Worker chạy trực tiếp trên máy cần `SUBMISSION_CLAMAV_HOST` và `SUBMISSION_CLAMAV_PORT` trỏ đến clamd tin cậy. Để chạy ca T-084 trên hạ tầng thật, cung cấp `DATABASE_URL`, `REDIS_URL`, `T083_TEST_S3_ENDPOINT`, các biến S3/SMTP trong `.env.example`, địa chỉ clamd và `T084_TEST_REDIS_URL` của một Redis test riêng dành cho Worker. Có thể đổi cổng health của Worker test bằng `T084_TEST_WORKER_PORT` (mặc định `14084`).

```bash
pnpm --filter @ud-nexus/web test:integration -- lib/submissions/submissions.integration.test.ts
```

Smoke test chạy trong project Compose riêng với cổng trống ngẫu nhiên, xong thì xóa container và volume của nó, nên không đụng tới stack dev đang chạy. Lần đầu mất vài phút để build image. Đặt `KEEP_SMOKE_STACK=1` nếu muốn giữ stack lại để xem lỗi.

**Đổi mật khẩu mà giữ dữ liệu.** PostgreSQL chỉ đọc `POSTGRES_PASSWORD` khi tạo CSDL lần đầu, nên đổi mật khẩu ngay trên CSDL đang chạy rồi mới sửa `.env`:

```bash
docker compose exec postgres psql -U udnexus -d udnexus -c "ALTER USER udnexus WITH PASSWORD 'mat-khau-moi'"
# Sửa POSTGRES_PASSWORD và mật khẩu trong DATABASE_URL trong .env, rồi tạo lại các container dùng biến này:
docker compose up -d
```

MinIO đọc `MINIO_ROOT_PASSWORD` mỗi lần khởi động: sửa biến này cùng `S3_SECRET_ACCESS_KEY` trong `.env`, rồi chạy `docker compose up -d`. Tệp đã tải lên vẫn còn.

**Xóa toàn bộ môi trường cục bộ.** Chỉ khi muốn làm lại từ đầu: `docker compose down -v` xóa cả ba volume, gồm CSDL PostgreSQL, dữ liệu Redis và mọi tệp trong MinIO. Muốn xóa riêng một phần thì xóa đúng volume đó sau khi `docker compose down`, ví dụ `docker volume rm ud-nexus_postgres-data`.

### Kho tệp dự thi

Web và Worker dùng chung một bucket riêng tư. Bỏ trống `S3_ENDPOINT` để dùng MinIO cục bộ. Xóa dòng `S3_ENDPOINT=http://localhost:9000` trong tệp `.env` cũ khi chạy các ứng dụng trong Compose. Đặt `S3_ENDPOINT` để chuyển kho. Adapter mặc định dùng `us-east-1` cho MinIO và endpoint S3 toàn cục, lấy region từ endpoint AWS S3 theo vùng và dùng `auto` cho endpoint `https://<account-id>.r2.cloudflarestorage.com`. Có thể đặt `S3_REGION` để ghi đè, ví dụ khi dùng tên miền riêng. `S3_BUCKET`, `S3_ACCESS_KEY_ID` và `S3_SECRET_ACCESS_KEY` phải có giá trị hợp lệ cho kho đích. `S3_FORCE_PATH_STYLE` mặc định là `true`. Bucket cần quyền Get/Put/Delete Object và tắt versioning nếu cần xóa vật lý ngay. Khi chuyển kho có dữ liệu, giữ nguyên key của các object và xử lý các sự kiện dọn tệp đang chờ trước khi đổi endpoint.

`SUBMISSION_FILE_MAX_BYTES` mặc định là 20 MiB (20971520 byte) và có thể giảm theo cấu hình. [Hợp đồng tích hợp tệp dự thi](docs/design/08-tich-hop-tep-du-thi.md).

Khi chạy kiểm thử tệp, đặt `DATABASE_URL` và `REDIS_URL` của môi trường thử nghiệm, `T083_TEST_S3_ENDPOINT` của MinIO thử nghiệm và các biến truy cập bucket trên. Chạy hai bộ kiểm tra sau.

```bash
pnpm --filter @ud-nexus/web test:integration lib/submissions/submissions.integration.test.ts
pnpm --filter @ud-nexus/worker test:integration:db src/outbox/poll.integration.test.ts
```

## Quy ước nhánh và Pull Request cho nhóm 5 thành viên
- `main`: Nhánh ổn định phục vụ nghiệm thu và phát hành production (cấm push thẳng).
- `develop`: Nhánh tích hợp hằng ngày của cả nhóm, tự triển khai Staging (cấm push thẳng). CI chạy cho mọi Pull Request vào `develop` và `main`.
- `<loại>/<số-task>-<mô-tả-tiếng-Anh>`: Nhánh phát triển tách từ `develop`, gắn đúng số issue GitHub (ví dụ: `feature/66-publish-results-atomically`).
- **1 PR = 1 issue**, mô tả PR theo mẫu `.github/pull_request_template.md` bắt buộc có `Closes #<số issue>`, `**Task:** T-xxx`, hướng dẫn kiểm tra và **tối thiểu 1 ảnh chụp minh chứng** (do workflow `pr-gate` tự động chặn nếu thiếu).
- **Quyền review & review chéo:** chỉ **3 thành viên nòng cốt** — **Phú (`TV1 · @cat1454`)**, **Tuyền (`TV2 · @lacachua`)**, **Ngọc (`TV3 · @hmngoc476`)** — được quyền review & approve PR (`CODEOWNERS` + `pr-gate`). Mọi PR tự gắn `Tuyền` và `Ngọc` review. PR của `TV2–TV5` merge khi **`TV1` (Phú) approve** trên commit mới nhất (approve của Phú ghi đè yêu cầu sửa); PR của `TV1` chỉ cần CI đạt. Chi tiết xem [07 · GitHub](./docs/project/07-github.md).

## Trước khi nhận task

Đọc [quy định làm việc của nhóm](CONTRIBUTING.md), mở [Project #3](https://github.com/users/cat1454/projects/3) và lọc theo người phụ trách. Khi mở PR, điền [mẫu mô tả và ảnh minh chứng](.github/pull_request_template.md).

Khi giao task cho AI, dùng [hướng dẫn và prompt mẫu](CONTRIBUTING.md#dùng-ai-cho-một-task). Quy tắc dành cho trợ lý nằm trong [AGENTS.md](AGENTS.md).
