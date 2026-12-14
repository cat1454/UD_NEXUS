# Hướng dẫn cho trợ lý AI trong UD_NEXUS

- Đọc [README](README.md), [quy định đóng góp](CONTRIBUTING.md) và issue được giao trước khi sửa. Dùng tiêu chí hoàn thành trong issue để xác định phạm vi.
- Kiểm tra nhánh và các thay đổi đang có. Giữ lại công việc của thành viên khác. Với task phát triển, làm trên nhánh riêng tách từ develop. Đặt tên theo số task và mô tả tiếng Anh như `feature/21-create-team-invite-code`.
- Đối chiếu hành vi với đặc tả và tài liệu có trong nhánh đang làm. Nếu tài liệu mâu thuẫn hoặc thiếu quyết định nghiệp vụ, nêu rõ câu hỏi cho người phụ trách.
- Chạy các kiểm tra liên quan, ghi đúng lệnh và kết quả. Nêu rõ phần chưa chạy được để người phụ trách kiểm tra tiếp.
- Khi được yêu cầu soạn PR, dùng [mẫu của nhóm](.github/pull_request_template.md), điền đúng số issue và mã task. Dùng ảnh chụp kết quả thực tế.
- Chỉ commit, push, mở PR hoặc sửa dữ liệu trên GitHub khi người phụ trách giao việc đó. Review và approve thuộc về người được phân công trong CONTRIBUTING.md.

## Bản đồ mã

Đọc bảng này để biết cần mở tệp nào, tránh quét cả repo. Trước khi sửa trong một app hoặc package, đọc `AGENTS.md` của thư mục đó nếu có.

| Thư mục | Nội dung | Kiểm tra |
|---|---|---|
| `apps/web` | Next.js: route API trong `app/api/v1/**/route.ts` (bao bởi `lib/api/route.ts`, danh mục endpoint `lib/api/endpoints.ts`, OpenAPI `lib/api/openapi.ts`), xác thực và OIDC Google trong `lib/auth/` | `pnpm --filter @ud-nexus/web test` |
| `apps/realtime` | Máy chủ Socket.IO, cổng 4001 (`src/index.ts`), xác thực phiên khi bắt tay, Redis adapter | `pnpm --filter @ud-nexus/realtime test`; `test:integration` cần Postgres và Redis |
| `apps/worker` | Hàng đợi BullMQ: `job-registry.ts`, `job-runtime.ts`, `schedule.ts`; health ở cổng 4002 | `pnpm --filter @ud-nexus/worker test` |
| `packages/core` | Logic dùng chung: lỗi và danh mục lỗi API, phân trang, validation (`src/api/`), consent và xác minh (`src/auth/`), Phiên ghép đội (`src/drop/`), biến môi trường (`src/env.ts`) | `pnpm --filter @ud-nexus/core test` |
| `packages/db` | Prisma: `prisma/schema/` (mỗi miền một tệp), `prisma/migrations/`, seed; client sinh ra ở `src/generated/`; truy vấn đọc dùng chung như quyền theo phạm vi (`src/access-grants.ts`) | `pnpm --filter @ud-nexus/db test`; `test:integration` cần Postgres |
| `packages/mailer` | Mailer SMTP dùng chung qua `nodemailer`: đọc cấu hình `SMTP_*` / `MAIL_FROM` (`src/config.ts`), gửi email giao dịch / OTP (`src/mailer.ts`) | `pnpm --filter @ud-nexus/mailer test` |
| `packages/link-check` | Kiểm tra liên kết bài nộp phía máy chủ chống SSRF (`node:dns` + `node:https` DNS pinning, dùng chung Web T-058 và Worker T-088) | `pnpm --filter @ud-nexus/link-check test` |
| `packages/eslint-config`, `packages/tsconfig` | Cấu hình dùng chung | — |
| `scripts/project` | Đồng bộ `plan.json` với Issues và Project, cổng review PR | `node --test scripts/project/*.test.mjs` |
| `scripts/design` | Sinh sheet thiết kế từ `docs/design/data/*.json` | `python scripts/design/build_sheet.py --check` |
| `scripts/docker` | Kiểm tra Compose | `pnpm test:compose:config` |
| `scripts/ci` | Phạm vi thay đổi của PR: CI bỏ bước nặng khi không cần (`change-scope.mjs`) | `node --test scripts/ci/*.test.mjs` |

Lệnh chạy, cổng và Docker Compose: xem mục Cài đặt trong [README](README.md).

## Ranh giới

- Chỉ sửa trong các thư mục mà task cần. Nếu phải sửa thêm app hoặc package khác, nêu lý do trong PR.
- Các app không import lẫn nhau. Mã dùng chung đặt trong `packages/*`: quy tắc nghiệp vụ dạng hàm thuần ở `packages/core`, truy cập CSDL ở `packages/db`.
- Không sửa tay tệp sinh ra. Sửa nguồn rồi chạy lại lệnh sinh:
  - `packages/db/src/generated/`: sinh từ `prisma/schema/` bằng `db:generate`.
  - `docs/design/01-*.md` đến `05-*.md`: sinh từ `docs/design/data/*.json` và `docs/project/plan.json` bằng `scripts/design/build_sheet.py`. Script cũng sinh `docs/design/UD_NEXUS_Thiet-ke.xlsx`, tệp này nằm trong `.gitignore`, không commit.
  - `docs/project/02-tasks.md`: sinh từ `docs/project/plan.json`.

## Tài liệu nguồn

Chỉ mở phần liên quan tới task. Tìm theo mã (`API-xxx`, `T-xxx`, `SC-xx`, tên bảng) thay vì đọc cả tệp.

- Đặc tả gốc: `UD_NEXUS_Dac-ta-de-tai.xlsx`. Mã chức năng và mã quy tắc lấy nguyên từ đây.
- Task, phụ thuộc, người phụ trách: `docs/project/plan.json`.
- API, CSDL, UI: dữ liệu gốc ở `docs/design/data/` (`api.json`, `db.json`, `ui.json`) và quy ước chung ở `docs/design/data/CONTRACT.md`.
- Phiên ghép đội: `docs/design/06-phien-ghep-doi-test-cases.md`. Phân quyền NCKH: `docs/design/07-hop-dong-phan-quyen-nckh.md`.
- Quyết định kiến trúc (ADR): `docs/project/06-tradeoff.md`.
- Không cần đọc: `docs/**/evidence/`, `docs/design/wireframes/`, các tệp `.xlsx` sinh ra, `pnpm-lock.yaml`.
