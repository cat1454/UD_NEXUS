# Audit core (T-028, phiên 1)

`appendAuditLog(tx, input)` phải nhận transaction nghiệp vụ ở mức `ReadCommitted`.
Helper thử SAVEPOINT/RELEASE ngay đầu để PostgreSQL từ chối client autocommit;
không dựa vào thuộc tính của Prisma proxy để đoán transaction.
Khóa `pg_advisory_xact_lock(hashtext('audit_logs_chain'))` giữ đến commit/rollback;
sequence được lấy sau khóa, đọc đuôi sau khi lấy khóa. Mức snapshot cao hơn bị từ
chối để không đọc đuôi cũ sau khi chờ writer khác. Các writer phải dùng helper này.
`appendOrganizerMemberAudit` giữ hợp đồng của PR #285 và gọi cùng helper.

Hash là SHA-256 của `prevHash + canonicalAuditJson(content)` (UTF-8). Genesis gồm
64 số 0. Content chứa tất cả cột trừ `prevHash`/`rowHash`; khóa object được sắp xếp
theo thứ tự từ điển, array giữ thứ tự, id bigint thành chuỗi, UUID chữ thường,
Date ISO UTC chính xác millisecond, IP dùng PostgreSQL `inet::text`, JSON được
chuẩn hóa qua JSON transport trước khi hash. SQL NULL và JSON null cùng biểu diễn
`null`. Giữ tương thích hash T-025 (IP null); không hash object Prisma chưa lọc cột.
Không truyền token, OTP hay toàn bộ hồ sơ người dùng: caller chọn ID/trạng thái tối thiểu.

`verifyAuditLogIntegrity(db, { from?, to? }, { batchSize? })` dùng khoảng timestamp đóng,
duyệt theo thứ tự id bằng keyset batch (mặc định 1000 dòng/lần) nên bộ nhớ không phụ thuộc
kích thước bảng. Predecessor của mỗi dòng là dòng có id liền trước trong toàn bảng (lấy trước
khi lọc), nên xử lý được mốc thời gian không tăng theo id. Writer lấy id sau khóa chuỗi nên thứ
tự id trùng thứ tự commit: dòng ghi thêm trong lúc duyệt chỉ nối đuôi, không đổi liên kết đã
kiểm. `checkedCount` gồm cả dòng hỏng đầu tiên; `firstBrokenId` là chuỗi hoặc null. Chỉ xác
minh dòng trong khoảng và liên kết trực tiếp, không xác minh toàn bộ prefix ngoài khoảng.
Timestamp bị sửa thêm microsecond sẽ bị báo hỏng. Hash không thay thế checkpoint bên ngoài:
owner/superuser có thể viết lại toàn bộ chuỗi hoặc xóa đuôi sau khi vô hiệu hóa trigger.

`toAuditCorrelationId` giữ X-Correlation-Id dạng UUID, còn lại lưu `null` (cột UUID).

Migration `20261215130000_add_audit_log_append_only_triggers` lấy nguyên từ PR #285
(head `580a6e0`); không tạo trigger UPDATE/DELETE thứ hai. Migration T-028 tiếp theo
chỉ thêm chặn TRUNCATE và thu hồi quyền PUBLIC. Khi gộp T-025, giữ cùng migration
và helper đã mở rộng, không tạo lại chúng với tên khác.

## Lớp API (phiên 2)

- API-127 `GET /api/v1/admin/audit-logs` và API-128 `GET /api/v1/admin/audit-logs/integrity`
  ở `apps/web/lib/admin/audit-logs/`, chỉ Admin, chỉ đọc. API-128 gọi verifier ở trên.
- `defaultAdminEmailDomainDeps.recordAudit` (T-027) dùng `recordEmailDomainAudit`, gọi
  `appendAuditLog` trên transaction của mutation; lỗi audit rollback thay đổi tên miền.

## Quyền runtime

Compose hiện dùng `POSTGRES_USER` cho cả migration và runtime. Cần provision login
runtime riêng (không owner/superuser, không thành viên role quản trị) và cấp quyền
nghiệp vụ cho các bảng khác theo môi trường. Không cấp ALL ON ALL TABLES sau bước
cứng hóa audit. Dùng tài khoản owner riêng để migrate; không đưa credentials owner
vào Web/Realtime/Worker. Phiên 1 không thay credentials của stack đang chạy.

Với psql kết nối bằng tài khoản migration, chạy trong transaction:

```sql
BEGIN;
SET LOCAL search_path = public; -- thay bằng schema triển khai
SET LOCAL ud_nexus.audit_runtime_role = 'udnexus_runtime'; -- role đã provision
\i packages/db/scripts/audit-runtime-grants.sql
COMMIT;
```

Bật `psql -v ON_ERROR_STOP=1`. Script cấp SELECT/INSERT cho audit và USAGE cho
sequence, từ chối owner/role đặc quyền/quyền kế thừa nguy hiểm. Chạy lại sau thay
đổi quyền; migration không tự đoán tên login môi trường. Test dùng role NOLOGIN
tạm và `SET LOCAL ROLE` để xác minh privilege thật, dọn role/schema khi xong.
Trigger vẫn chặn UPDATE/DELETE/TRUNCATE trực tiếp với owner; owner có quyền ALTER
TABLE nên việc tách runtime role là điều kiện bắt buộc trước triển khai.
