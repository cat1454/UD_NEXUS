# packages/results-publisher

Dịch vụ công bố kết quả theo vòng (B09, QT10, T-065), dùng chung cho Web (API-104) và Worker (job hẹn giờ).

- Vì sao là gói riêng: `packages/core` chỉ có hàm thuần, `packages/db` không chứa logic nghiệp vụ, các app không import lẫn nhau. Gói này giữ phần ghi nhiều bảng trong một giao dịch, giống `link-check` và `mailer` là gói dùng chung có logic. Quy tắc quyết định (công bố hay hẹn, vòng đến hạn hay chưa) là hàm thuần ở `@ud-nexus/core` (`decidePublishRequest`, `decideDuePublish`).
- Một giao dịch: khóa dòng `rounds` (`FOR UPDATE`), `competition_results` STAGED → PUBLISHED, `rounds.results_published_at`, audit, Outbox `NOTIFY` mỗi đội. Lỗi bất kỳ thì hoàn tác toàn bộ.
- Hàng đợi chỉ là tín hiệu, CSDL là nguồn sự thật: `publishDueRound` đọc lại trạng thái dưới khóa nên job cũ, đổi giờ, lặp hay hai tiến trình đồng thời chỉ chuyển trạng thái một lần.
- Điểm ghi audit là `AuditWriter` (`src/audit.ts`). `writeAuditDirect` ghi trực tiếp tới khi T-028 có trigger và khóa tuần tự; thay ở đó, không sửa logic công bố.
- Không import Next.js, BullMQ, Redis; không kiểm quyền (nơi gọi dùng `findRoundScope` + `assertAccess`).
- Kiểm tra: `pnpm --filter @ud-nexus/results-publisher test`; `test:integration` cần PostgreSQL.
