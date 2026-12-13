# packages/db

Prisma schema, migration, seed và client dùng chung cho Web, Realtime, Worker.

- Đổi schema: sửa tệp trong `prisma/schema/`, đối chiếu `docs/design/data/db.json`, rồi tạo migration bằng `pnpm --filter @ud-nexus/db db:migrate`. Không sửa migration đã merge; cần đổi thì tạo migration mới.
- Schema chia theo miền (ADR-29): `base.prisma` (generator, datasource), `account.prisma`, `competition.prisma`, `drop.prisma`... Model mới vào tệp của miền; miền mới thì tạo tệp mới, mở đầu bằng một dòng chú thích nêu task và các bảng.
- Quan hệ ngược tới model của miền khác (`User`, `Team`, `Competition`, `University`...) thêm vào đoạn của miền mình trong model đó: các dòng liền nhau, ngăn với đoạn khác bằng dòng trống, mở đầu bằng `// <Miền> (T-xxx)`. Miền chưa có đoạn thì thêm đoạn mới ở cuối khối quan hệ. Không chen vào đoạn của miền khác.
- Chạy `pnpm --filter @ud-nexus/db db:format` trước khi commit. Nếu vẫn xung đột ở hai đoạn tiếp giáp trong cùng model, giữ cả hai đoạn rồi chạy lại `db:format`.
- Không sửa tay `src/generated/` (sinh bằng `db:generate`, không commit).
- Seed phải chạy lại nhiều lần không sinh bản ghi trùng (upsert). Tài khoản mẫu chỉ tạo khi `SEED_DEMO_ACCOUNTS=true`.
- Dữ liệu seed nằm trong package, cạnh mã đọc nó (ví dụ `src/seed/email-domains-seed.json`). Không import tệp ngoài `packages/db`, vì image Docker không chứa `docs/`.
- Không viết logic nghiệp vụ ở đây; chỉ có client, kiểu dữ liệu và seed.
- Kiểm tra: `pnpm --filter @ud-nexus/db test`. Migration, ràng buộc và seed cần Postgres: `test:integration` (CI còn kiểm tra schema khớp migration bằng `prisma migrate diff`).
