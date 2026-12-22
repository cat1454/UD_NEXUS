# UD_NEXUS — Hướng dẫn cho trợ lý AI

## 1. Nguyên tắc

- [CONTRIBUTING.md](CONTRIBUTING.md) là nguồn chuẩn về quy trình và quyền review của cả nhóm. Tệp này chỉ dẫn liên kết và bổ sung phần dành cho trợ lý AI, không nới quyền. Khi sửa quy trình ở đó, sửa phần dẫn chiếu ở đây trong cùng thay đổi. Nếu hai tệp lệch nhau, theo `CONTRIBUTING.md` và báo chỗ lệch.
- Xác định đúng tài khoản đang dùng, không mặc định người dùng là Phú.
- Giữ thay đổi của người khác. Chỉ commit, push, cập nhật GitHub hoặc merge PR khi được giao đúng thao tác đó. Khi được yêu cầu kiểm tra, chỉ báo kết quả và phần lệch.
- Bám tiêu chí issue và đặc tả trên nhánh đang làm. Nếu có mâu thuẫn hoặc thiếu quyết định nghiệp vụ, nêu câu hỏi cho người phụ trách để nhóm thống nhất trên issue.

## 2. Tiết kiệm token

Nội dung đã in ra được gửi lại ở mọi lượt sau, nên output lệnh là phần tốn token nhất. Giữ mỗi lệnh dưới khoảng 150 dòng.

- **Diff:** xem `git diff --stat` hoặc `gh pr diff <số> --name-only` trước, rồi diff từng tệp cần đọc.
- **Mã và tài liệu:** tìm bằng `rg -n` trong thư mục liên quan (không có `rg` thì dùng `git grep -n`), rồi đọc đúng khoảng dòng. Không `cat` hay `git show <nhánh>:<tệp>` cả tệp dài.
- **GitHub:** chỉ lấy trường cần dùng bằng `--json` và `--jq`.
- **Đọc lại:** không chạy lại lệnh khi dữ liệu chưa đổi. Tệp này thường được nạp sẵn đầu phiên, chỉ mở khi chưa có trong ngữ cảnh.
- Chỉ mở lockfile, tệp sinh, evidence và wireframes khi task cần.

Các tệp kế hoạch và thiết kế dài hơn 100 nghìn ký tự. Chỉ lấy mục cần tra:

```bash
rg -A 26 'id.: .T-021' docs/project/plan.json                # task, đủ tiêu chí và phụ thuộc
rg '^\| API-104' docs/design/02-tai-lieu-api.md              # API; sự kiện Socket.IO dùng WS-xx
rg -A 30 '^### .rounds.$' docs/design/03-thiet-ke-csdl.md    # bảng CSDL
rg '^\| SC-20' docs/design/05-thiet-ke-ui.md                 # màn hình
```

## 3. Chọn skill

Ưu tiên skill được yêu cầu. Nếu tự chọn, đối chiếu mục tiêu với mô tả skill, chọn một skill chính và chỉ đọc `SKILL.md` liên quan. Chỉ bổ sung khi cần. Việc đơn giản hoặc thiếu skill tùy chọn thì dùng công cụ sẵn có. Không tự gọi thêm agent hoặc mở rộng phạm vi theo skill.

- **Web** — thiết kế `frontend-design`, rà soát UI và khả năng tiếp cận `web-design-guidelines`.
- **Kiểm thử** — Playwright `e2e-testing`, kiểm tra trước bàn giao `verification-loop`.
- **Vận hành** — issue, PR và CI `github-ops`, Docker Compose `docker-patterns`.
- **Hội thoại** — chọn độ dài trả lời khi người dùng yêu cầu `token-budget-advisor`.

## 4. Quy trình

1. Chạy `git status -sb`. Đọc issue được giao và phần liên quan trong [README](README.md). Trước khi sửa, đọc `AGENTS.md` của app hoặc package liên quan nếu có.
2. Nhận việc, chuyển thẻ và đặt tên nhánh theo [Trước khi viết code](CONTRIBUTING.md#trước-khi-viết-code). Đối chiếu `depends` trong `plan.json` với dòng **Phụ thuộc** và liên kết **Blocked by** trên GitHub. Báo người phụ trách nếu còn vướng.
3. Sửa trong phạm vi task, kiểm tra diff và chạy test liên quan. Người nhận task tự đọc lại diff và chạy luồng chính theo [Dùng AI cho một task](CONTRIBUTING.md#dùng-ai-cho-một-task).
4. Chỉ tạo worktree khi cần làm hoặc review song song. Khi PR đã merge hoặc review đã gửi, gỡ worktree do mình tạo bằng `git worktree remove <đường-dẫn>`. Không dùng `--force`; nếu Git báo còn thay đổi thì giữ lại và báo người dùng.

### 4.1. Khi làm việc với PR

Đọc mục tương ứng trước khi thao tác: [mở PR](CONTRIBUTING.md#mở-pull-request), [người duyệt và điều kiện merge](CONTRIBUTING.md#ai-duyệt-pr), [hoàn thành](CONTRIBUTING.md#khi-hoàn-thành). Khi được giao merge, chỉ merge nếu commit mới nhất đủ điều kiện ở đó.

- **Review.** Đọc issue, diff và chạy lại các bước trong PR. Nếu cần sửa, dùng **Request changes** kể cả với Draft, nêu vị trí, ảnh hưởng và cách kiểm tra lại. Dùng **Comment** cho góp ý không chặn. Kiểm tra SHA mới nhất trước khi gửi. Nếu SHA đổi, xem lại diff và kiểm thử phần thay đổi trước khi quyết định.
- **Sửa theo review.** Đọc các luồng thảo luận, thêm test hồi quy phù hợp và đẩy bản sửa lên cùng nhánh. Trả lời từng yêu cầu, ghi commit, kết quả và phần còn thiếu. Dùng **Re-request review** cho người đã yêu cầu sửa, trừ khi họ đang được yêu cầu hoặc đã review bản mới. Không tự dismiss review.
- **Quản lý PR khi được giao.** Gắn tác giả làm assignee và đồng bộ label theo issue. Nếu người phụ trách issue khác tác giả, báo lại và giữ nguyên phân công. Khi kiểm tra người review, xem cả yêu cầu đang chờ và review đã gửi. [Workflow](.github/workflows/pr-gate.yml) chỉ gắn reviewer khi mở hoặc mở lại PR đã sẵn sàng và khi chuyển Draft sang Ready for review.

### 4.2. Kiểm tra CI

Đối chiếu sáu check bắt buộc trên commit mới nhất:

- `pr-body-and-image`, `pr-cross-review`, `plan`: cùng do một job trong [pr-gate.yml](.github/workflows/pr-gate.yml) ghi.
- `build-test`, `db-migrate`: chỉ gộp kết quả. Khi đỏ, mở log của job trong `needs` ở [ci.yml](.github/workflows/ci.yml), ví dụ `quality-build`, `e2e`, `drop-e2e` hoặc `integration-*`.
- `compose-smoke`: tự chạy và có log riêng.

Xem bước **Phạm vi thay đổi** trong job `scope` trước khi kết luận test nào đã chạy, vì CI có thể bỏ qua các bước nặng. Khi thiếu check hoặc vừa đổi nhánh đích, làm theo [Mở pull request](CONTRIBUTING.md#mở-pull-request).

## 5. Bản đồ mã và kiểm thử

Chạy `pnpm --filter @ud-nexus/<tên> test` với tên thư mục cuối. Xem README để chạy ứng dụng và E2E.

- `apps/web` — Next.js, `app/api/v1/**/route.ts`, `lib/api/{route,endpoints,openapi}.ts`, OIDC trong `lib/auth/`. Tùy bộ test, `test:integration` cần Postgres, Redis và Mailpit. Chạy E2E bằng `pnpm test:e2e` ở gốc repo.
- `apps/realtime` — Socket.IO, `src/index.ts`. `test:integration` cần Postgres và Redis.
- `apps/worker` — BullMQ, `job-registry.ts`, `job-runtime.ts`, `schedule.ts`. Dùng `test:integration` cho hàng đợi Redis và `test:integration:db` cho các job dùng Postgres.
- `packages/core` — quy tắc nghiệp vụ, mỗi miền một thư mục trong `src/`; đọc biến môi trường ở `src/env.ts`.
- `packages/db` — Prisma, seed và truy vấn dùng chung trong `src/`, ví dụ `access-grants.ts`. `test:integration` cần Postgres.
- `packages/mailer` — SMTP, OTP trong `src/{config,mailer}.ts`.
- `packages/link-check` — kiểm tra liên kết chống SSRF cho web và worker.
- `packages/results-publisher` — công bố kết quả theo vòng cho web và worker. `test:integration` cần Postgres.
- `packages/object-storage` — kho tệp S3/MinIO cho web và worker. Gói chưa có script `test` nên lệnh trên thoát mã 0 mà không chạy gì; dùng `typecheck`, `lint` và `apps/web/lib/submissions/file-storage.test.ts`.

Trong `scripts/`, dùng `node --test scripts/<tên>/*.test.mjs` cho `project` hoặc `ci`, `node --test scripts/backup/<tệp>.test.mjs` cho `backup` (`nightly` cần Docker đang chạy), `python scripts/design/build_sheet.py --check` cho `design`, `pnpm test:compose:config` cho `docker`.

## 6. Ranh giới

Các app không import nhau. Đặt hàm nghiệp vụ thuần trong `packages/core`, truy cập CSDL trong `packages/db`. `pnpm lint` chặn import chéo app, `route.ts` gọi thẳng CSDL, `apps/web/lib` import `components` và `packages/core` phụ thuộc framework hoặc CSDL (`packages/eslint-config/boundaries.js`). Tệp mã tối đa 800 dòng, không tính tệp test; các tệp cũ đang vượt nằm trong danh sách ngoại lệ ở `eslint.config.js`, tách xong thì xóa khỏi danh sách. Giải thích trong PR nếu sửa chéo app hoặc package.

Sửa nguồn rồi sinh lại, không sửa tay đầu ra.

- `packages/db/prisma/schema/` → `db:generate` → `packages/db/src/generated/`.
- `docs/project/plan.json` → `node scripts/project/plan.mjs render` → `docs/project/02-tasks.md`.
- `plan.json` và `docs/design/data/*.json` → `scripts/design/build_sheet.py` → `docs/design/01-*.md` đến `05-*.md`. Không commit Excel sinh ra.

## 7. Tài liệu nguồn

- Giữ nguyên mã chức năng và quy tắc từ `UD_NEXUS_Dac-ta-de-tai.xlsx`.
- Trong `docs/project/`, xem `plan.json` cho task, phụ thuộc, người phụ trách và `06-tradeoff.md` cho ADR.
- Trong `docs/design/`, xem `data/CONTRACT.md`, `data/{api,db,ui}.json`, các đặc tả từ `06-` trở đi và `design-system.md` cho giao diện, tùy task.

## 8. Hoàn thành

- Đối chiếu từng tiêu chí. Kiểm thử phần đã sửa và các bên sử dụng bị ảnh hưởng.
- Báo ngắn gọn tệp đã đổi, lệnh đã chạy, kết quả thực tế, phần chưa chạy và việc cần kiểm tra tay.
- Sau khi cập nhật PR, đọc lại GitHub theo mục 4.1–4.2. Báo rõ xung đột, review đang chờ, yêu cầu sửa và check còn thiếu, đang chạy hoặc thất bại.
