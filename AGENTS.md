# UD_NEXUS — Hướng dẫn cho trợ lý AI

## 1. Nguyên tắc

- Áp dụng cho cả nhóm. [CONTRIBUTING.md](CONTRIBUTING.md) quy định quy trình và quyền review. Xác định đúng tài khoản đang dùng, không mặc định người dùng là Phú.
- Giữ thay đổi của người khác. Chỉ commit, push, cập nhật GitHub hoặc merge PR khi được giao đúng thao tác đó. Khi được yêu cầu kiểm tra, chỉ báo kết quả và phần lệch.
- Bám tiêu chí issue và đặc tả trên nhánh đang làm. Nếu có mâu thuẫn hoặc thiếu quyết định nghiệp vụ, nêu câu hỏi cho người phụ trách để nhóm thống nhất trên issue.

## 2. Tiết kiệm token

- Dùng `rg` trong thư mục liên quan, tìm theo T-xxx, API-xxx, SC-xx, tên bảng hoặc hàm. Đọc đoạn khớp và ngữ cảnh cần thiết. Dùng `git diff` để xem phần đổi.
- Tránh quét repo, đọc lại nội dung không đổi hoặc in toàn bộ mã và log. Chỉ mở lockfile, tệp sinh, evidence và wireframes khi task cần.

## 3. Chọn skill

Ưu tiên skill được yêu cầu. Nếu tự chọn, đối chiếu mục tiêu với mô tả skill, chọn một skill chính và chỉ đọc `SKILL.md` liên quan. Chỉ bổ sung khi cần. Việc đơn giản hoặc thiếu skill tùy chọn thì dùng công cụ sẵn có. Không tự gọi thêm agent hoặc mở rộng phạm vi theo skill.

- **Web** — thiết kế `frontend-design`, rà soát UI và khả năng tiếp cận `web-design-guidelines`, đo tốc độ tải trang `web-perf`.
- **Kiểm thử** — TDD `tdd-workflow`, Playwright `e2e-testing`, kiểm tra trước bàn giao `verification-loop`.
- **CSDL** — migration Prisma `database-migrations`, truy vấn và chỉ mục PostgreSQL `postgres-patterns`.
- **Vận hành** — Docker Compose `docker-patterns`, triển khai `deployment-patterns`, issue, PR và CI `github-ops`.
- **Hội thoại** — thu gọn ngữ cảnh `strategic-compact`, chọn độ dài trả lời khi người dùng yêu cầu `token-budget-advisor`.

## 4. Quy trình

1. Chạy `git status -sb`. Đọc phần liên quan trong [README](README.md), [CONTRIBUTING.md](CONTRIBUTING.md) và issue được giao. Trước khi sửa, đọc `AGENTS.md` của app hoặc package liên quan nếu có.
2. Với task có issue, kiểm tra tiêu chí, assignee, label và hạn. Đối chiếu `depends` trong `plan.json` với dòng **Phụ thuộc** và các liên kết **Blocked by** trên GitHub. Khi thay đổi thứ tự hoặc quan hệ phụ thuộc, đồng bộ dòng **Phụ thuộc** trong mô tả issue và mục **Relationships → Blocked by** trên GitHub. Báo người phụ trách nếu còn vướng.
3. Khi bắt đầu, người phụ trách chuyển thẻ trên [Project #3](https://github.com/users/cat1454/projects/3) từ **Ready** sang **In progress**. Mỗi người làm tối đa hai việc cùng lúc.
4. Tạo nhánh từ `develop` đã cập nhật. Dùng `<loại>/<số-issue>-<mô-tả-tiếng-Anh>`, ví dụ `feature/21-create-team-invite-code` cho T-021. Loại nhánh gồm `feature`, `fix`, `hotfix`, `chore`, `docs`. Viết thường, cách từ bằng dấu gạch ngang.
5. Sửa trong phạm vi task, kiểm tra diff và chạy test liên quan. Người nhận task đọc lại diff, tự chạy luồng chính, chụp kết quả và chịu trách nhiệm giải thích thay đổi.

### 4.1. Khi làm việc với PR

- **Mở PR.** Mỗi PR công việc giải quyết một issue và nhắm vào `develop`. Dùng [mẫu nhóm](.github/pull_request_template.md), ghi đúng hai dòng liên kết (ví dụ `Closes #21` và `**Task:** T-021`), hướng dẫn kiểm tra và ít nhất một ảnh kết quả thật. Kiểm tra ảnh trong Preview, chỉ tích mục đã hoàn thành và chuyển thẻ issue sang **In review**. PR phát hành đi từ `develop` vào `main`.
- **Phân công.** Kiểm tra cả yêu cầu đang chờ và review đã gửi. Chỉ Phú (`@cat1454`), Tuyền (`@lacachua`) và Ngọc (`@hmngoc476`) được review, trừ tác giả. [Workflow](.github/workflows/pr-gate.yml) tự gắn reviewer khi mở hoặc mở lại PR đã sẵn sàng và khi chuyển Draft sang Ready for review.
- **Review.** Đọc issue, diff và chạy lại các bước trong PR. Nếu cần sửa, dùng **Request changes** kể cả với Draft, nêu vị trí, ảnh hưởng và cách kiểm tra lại. Dùng **Comment** cho góp ý không chặn. Kiểm tra SHA mới nhất trước khi gửi. Nếu SHA đổi, xem lại diff và kiểm thử phần thay đổi trước khi quyết định.
- **Sửa theo review.** Đọc các luồng thảo luận, thêm test hồi quy phù hợp và đẩy bản sửa lên cùng nhánh. Trả lời từng yêu cầu, ghi commit, kết quả và phần còn thiếu. Không tự dismiss review.
- **Chốt merge.** Phú giữ quyền chốt. PR của Thư, Đạt, Tuyền hoặc Ngọc cần Phú **Approve** trên commit mới nhất và CI đạt. Approve này ghi đè yêu cầu sửa của Tuyền hoặc Ngọc. PR của Phú chỉ cần CI đạt. Sau merge, kiểm tra issue và chuyển thẻ sang **Done** khi đủ tiêu chí.

#### Quy ước bổ sung khi được giao quản lý PR trên GitHub

- Với PR công việc, gắn tác giả làm assignee của PR và đồng bộ label theo issue. Nếu người phụ trách issue khác tác giả, báo lại và giữ nguyên phân công issue.
- Sau khi push bản sửa, dùng **Re-request review** cho người đã yêu cầu sửa. Không gửi trùng nếu họ đang được yêu cầu review hoặc đã review bản mới.

### 4.2. Kiểm tra CI

Đối chiếu `pr-body-and-image`, `pr-cross-review`, `plan`, `build-test`, `db-migrate` và `compose-smoke` trên commit mới nhất. Sửa tiêu đề, mô tả hoặc đổi nhánh đích không kích hoạt lại [CI mã nguồn](.github/workflows/ci.yml). Nếu PR đổi nhánh đích sang `develop` mà chưa có commit mới, merge `develop` vào nhánh hoặc đẩy commit rỗng để kích hoạt lại CI mã nguồn, theo [quy trình mở PR](CONTRIBUTING.md#mở-pull-request). Khi thiếu check, xem quy trình đó. Xem log **Phạm vi thay đổi** trước khi kết luận test nào đã chạy vì CI có thể bỏ qua các bước nặng.

## 5. Bản đồ mã và kiểm thử

Chạy `pnpm --filter @ud-nexus/<tên> test` với tên thư mục cuối. Xem README để chạy ứng dụng và E2E.

- `apps/web` — Next.js, `app/api/v1/**/route.ts`, `lib/api/{route,endpoints,openapi}.ts`, OIDC trong `lib/auth/`. Tùy bộ test, `test:integration` cần Postgres, Redis và Mailpit. Chạy E2E bằng `pnpm test:e2e` ở gốc repo.
- `apps/realtime` — Socket.IO, `src/index.ts`. `test:integration` cần Postgres và Redis.
- `apps/worker` — BullMQ, `job-registry.ts`, `job-runtime.ts`, `schedule.ts`. Dùng `test:integration` cho hàng đợi Redis và `test:integration:db` cho các job dùng Postgres.
- `packages/core` — `src/{api,auth,drop}/`, `src/env.ts`.
- `packages/db` — Prisma, seed, `src/access-grants.ts`. `test:integration` cần Postgres.
- `packages/mailer` — SMTP, OTP trong `src/{config,mailer}.ts`.
- `packages/link-check` — kiểm tra liên kết chống SSRF cho web và worker.

Trong `scripts/`, dùng `node --test scripts/<tên>/*.test.mjs` cho `project` hoặc `ci`, `python scripts/design/build_sheet.py --check` cho `design`, `pnpm test:compose:config` cho `docker`.

## 6. Ranh giới

Các app không import nhau. Đặt hàm nghiệp vụ thuần trong `packages/core`, truy cập CSDL trong `packages/db`. Giải thích trong PR nếu sửa chéo app hoặc package.

Sửa nguồn rồi sinh lại, không sửa tay đầu ra.

- `packages/db/prisma/schema/` → `db:generate` → `packages/db/src/generated/`.
- `docs/project/plan.json` → `node scripts/project/plan.mjs render` → `docs/project/02-tasks.md`.
- `plan.json` và `docs/design/data/*.json` → `scripts/design/build_sheet.py` → `docs/design/01-*.md` đến `05-*.md`. Không commit Excel sinh ra.

## 7. Tài liệu nguồn

- Giữ nguyên mã chức năng và quy tắc từ `UD_NEXUS_Dac-ta-de-tai.xlsx`.
- Trong `docs/project/`, xem `plan.json` cho task, phụ thuộc, người phụ trách và `06-tradeoff.md` cho ADR.
- Trong `docs/design/`, xem `data/CONTRACT.md`, `data/{api,db,ui}.json`, `06-phien-ghep-doi-test-cases.md` hoặc `07-hop-dong-phan-quyen-nckh.md` theo task.

## 8. Hoàn thành

- Đối chiếu từng tiêu chí. Kiểm thử phần đã sửa và các bên sử dụng bị ảnh hưởng.
- Báo ngắn gọn tệp đã đổi, lệnh đã chạy, kết quả thực tế, phần chưa chạy và việc cần kiểm tra tay.
- Sau khi cập nhật PR, đọc lại GitHub theo mục 4.1–4.2. Báo rõ xung đột, review đang chờ, yêu cầu sửa và check còn thiếu, đang chạy hoặc thất bại.

## 9. Đồng bộ với CONTRIBUTING.md

- `CONTRIBUTING.md` là nguồn chính sách quy trình và review của nhóm. Khi sửa quy trình hoặc quyền review trong `CONTRIBUTING.md`, cập nhật `AGENTS.md` trong cùng thay đổi để hướng dẫn trợ lý AI luôn khớp; không tạo quy tắc mâu thuẫn hoặc nới quyền so với `CONTRIBUTING.md`.
- Khi bắt đầu task, đối chiếu phần quy trình liên quan của hai tệp. Nếu phát hiện lệch, giữ `CONTRIBUTING.md` làm nguồn chuẩn, đồng bộ `AGENTS.md` nếu thay đổi thuộc phạm vi được giao; nếu ngoài phạm vi thì báo rõ điểm lệch.
