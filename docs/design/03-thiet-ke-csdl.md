<!-- TỰ SINH bằng `python scripts/design/build_sheet.py` từ docs/design/data/*.json và docs/project/plan.json. Đừng sửa tay. -->

# Tab 3 · Thiết kế CSDL

68 bảng PostgreSQL. Khóa chính dùng `UUID` (UUIDv7; riêng `audit_logs` dùng `BIGSERIAL` cho chuỗi băm); thời gian lưu UTC; trạng thái dùng `VARCHAR` + `CHECK`.

## 3.1. Bảng dữ liệu

### `universities`

Danh mục trường thành viên ĐHĐN (DUT, DUE, VKU, UTE, UED, UFLS, SMP, VNUK, Kon Tum…).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `code` | VARCHAR(20) | NOT NULL; UNIQUE; viết hoa | UNIQUE | — | — |
| `name` | VARCHAR(255) | NOT NULL | — | — | — |
| `is_active` | BOOLEAN | NOT NULL; DEFAULT TRUE | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `email_domains`

Tên miền thư điện tử chính thức; mỗi tên miền gắn một trường, loại tài khoản và nhà cung cấp đăng nhập (QT1, A02). Giữ account_type = STUDENT cho vku.udn.vn và ued.udn.vn theo seed T-005/T-011; không thêm MIXED, không tự cấp STAFF từ mailbox. Cấp STAFF phải qua xác minh Admin A01/A02 hoặc lời mời định danh đã xác minh (Q7); giữ quy tắc OTP của ADR-15.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `university_id` | UUID | NOT NULL | INDEX idx_email_domains_university (university_id) | universities.id | RESTRICT — không xóa trường khi còn tên miền |
| `domain` | VARCHAR(255) | NOT NULL; chữ thường, ví dụ sv1.dut.udn.vn; UNIQUE (LOWER(domain)) | UNIQUE (LOWER(domain)) | — | — |
| `account_type` | VARCHAR(10) | NOT NULL; CHECK IN ('STUDENT','STAFF') | — | — | — |
| `provider` | VARCHAR(10) | NOT NULL; CHECK IN ('GOOGLE','MICROSOFT') — v1.0 kích hoạt cả GOOGLE (OIDC/OTP) và MICROSOFT (xác minh OTP 6 số email trường — ADR-15); giữ sẵn mở rộng OIDC Microsoft 365 sau v1.0 | — | — | — |
| `tenant_id` | VARCHAR(64) | NULL; tùy chọn ở v1.0, bắt buộc ở tầng ứng dụng khi bật đăng nhập OIDC Microsoft 365 sau v1.0 | — | — | — |
| `is_active` | BOOLEAN | NOT NULL; DEFAULT TRUE | — | — | — |
| `updated_by_id` | UUID | NULL | — | users.id | SET NULL |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `users`

Tài khoản người dùng; vai trò hệ thống, trạng thái xác minh và chế tài. Không xóa vật lý, chỉ ẩn danh hóa (QT1, QT11, QT12).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `email` | VARCHAR(255) | NOT NULL; chữ thường; UNIQUE (LOWER(email)); khi ẩn danh hóa (QT12) đổi thành 'deleted+' \|\| id \|\| '@anonymized.local' | UNIQUE (LOWER(email)) | — | — |
| `school_email` | VARCHAR(255) | NULL; chữ thường; email trường ĐHĐN đã xác minh qua Google OIDC hoặc OTP 6 số (ADR-15); UNIQUE (LOWER(school_email)) WHERE school_email IS NOT NULL — chống 1 email trường xác minh nhiều tài khoản; khi ẩn danh hóa (QT12) đặt về NULL | UNIQUE ux_users_school_email (LOWER(school_email)) WHERE school_email IS NOT NULL | — | — |
| `full_name` | VARCHAR(150) | NOT NULL; khi ẩn danh hóa (QT12) đổi thành 'Người dùng đã xóa' | — | — | — |
| `auth_provider` | VARCHAR(10) | NOT NULL; CHECK IN ('GOOGLE','MICROSOFT') — v1.0 dùng GOOGLE, giữ sẵn mở rộng | — | — | — |
| `provider_subject` | VARCHAR(255) | NOT NULL; claim sub của OIDC; UNIQUE (auth_provider, provider_subject); khi ẩn danh hóa đổi thành 'deleted:' \|\| id để người dùng có thể đăng ký lại sau này | UNIQUE (auth_provider, provider_subject) | — | — |
| `system_role` | VARCHAR(10) | NOT NULL; DEFAULT 'STUDENT'; CHECK IN ('STUDENT','STAFF','ADMIN'); tự đổi STUDENT sang STAFF một lần khi xác minh email có account_type = STAFF (ADR-57), còn lại do Quản trị viên cấp | — | — | — |
| `university_id` | UUID | NULL; bắt buộc trước khi lập/gia nhập đội (U02) | INDEX idx_users_university (university_id) | universities.id | RESTRICT |
| `student_code` | VARCHAR(20) | NULL; UNIQUE (university_id, student_code) WHERE student_code IS NOT NULL; khi ẩn danh hóa (QT12) đặt về NULL | UNIQUE ux_users_student_code (university_id, student_code) WHERE student_code IS NOT NULL | — | — |
| `verification_status` | VARCHAR(20) | NOT NULL; CHECK IN ('DOMAIN_VERIFIED','UNVERIFIED','MANUALLY_VERIFIED'); v1.0 cấp DOMAIN_VERIFIED khi Google email_verified = true khớp email_domains hoặc xác minh OTP 6 số thành công tới school_email thuộc email_domains đang kích hoạt (ADR-15) | — | — | — |
| `identity_version` | INTEGER | NOT NULL DEFAULT 1; trigger tăng khi university_id hoặc student_code thực sự thay đổi | — | — | — |
| `admin_rejected_version` | INTEGER | NULL; phiên bản hồ sơ gần nhất bị Admin từ chối xác minh (API-120) | — | — | — |
| `verified_by_id` | UUID | NULL; BTC (B12) hoặc Admin (A01) xác minh | — | users.id | SET NULL |
| `verified_at` | TIMESTAMPTZ | NULL | — | — | — |
| `account_status` | VARCHAR(20) | NOT NULL; DEFAULT 'ACTIVE'; CHECK IN ('ACTIVE','ANON_RESTRICTED','SUSPENDED') | INDEX idx_users_account_status (account_status) | — | — |
| `anon_restricted_until` | TIMESTAMPTZ | NULL; hết hạn hạn chế ẩn danh 7 ngày (QT11) | — | — | — |
| `is_ready_for_team` | BOOLEAN | NOT NULL; DEFAULT FALSE; trạng thái sẵn sàng ghép đội (U03) | — | — | — |
| `thinking_axes_public` | BOOLEAN | NOT NULL; DEFAULT FALSE; biểu đồ 4 trục mặc định riêng tư (QT11) | — | — | — |
| `anonymized_at` | TIMESTAMPTZ | NULL; đã ẩn danh hóa theo yêu cầu xóa (QT12) | — | — | — |
| `bio` | VARCHAR(300) | NULL; giới thiệu ngắn trên hồ sơ năng lực (U03); khi ẩn danh hóa (QT12) đặt về NULL | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `auth_sessions`

Phiên đăng nhập lưu phía máy chủ; thời hạn theo vai trò, thu hồi tức thời (U01, QT1).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `user_id` | UUID | NOT NULL | INDEX idx_auth_sessions_user_active (user_id) WHERE revoked_at IS NULL | users.id | CASCADE — phiên là dữ liệu tạm của tài khoản |
| `token_hash` | CHAR(64) | NOT NULL; UNIQUE; SHA-256 của cookie ud_session | UNIQUE | — | — |
| `csrf_secret_hash` | CHAR(64) | NOT NULL; đối chiếu header X-CSRF-Token | — | — | — |
| `idle_timeout_minutes` | INTEGER | NULL; NULL = gia hạn trượt 7 ngày (Sinh viên, Cố vấn); 30 với Admin/BTC/Giám khảo | — | — | — |
| `last_seen_at` | TIMESTAMPTZ | NOT NULL | — | — | — |
| `expires_at` | TIMESTAMPTZ | NOT NULL | INDEX idx_auth_sessions_expires (expires_at) | — | — |
| `absolute_expires_at` | TIMESTAMPTZ | NOT NULL; tối đa 12 giờ với vai trò nhạy cảm; CHECK (absolute_expires_at >= expires_at) | — | — | — |
| `revoked_at` | TIMESTAMPTZ | NULL | — | — | — |
| `revoked_reason` | VARCHAR(20) | NULL; CHECK IN ('LOGOUT','ACCOUNT_LOCKED','EXPIRED','ADMIN') | — | — | — |
| `ip_address` | INET | NULL | — | — | — |
| `user_agent` | VARCHAR(255) | NULL | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `consent_records`

Ghi nhận chấp thuận xử lý dữ liệu cá nhân theo từng mục đích và phiên bản điều khoản (QT12, G05). idx_consent_user có thể trùng tiền tố UNIQUE (user_id, purpose, policy_version); giữ nguyên chỉ tối ưu sau EXPLAIN/workload thực tế.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `user_id` | UUID | NOT NULL | INDEX idx_consent_user (user_id) | users.id | RESTRICT — bằng chứng chấp thuận, tài khoản chỉ ẩn danh hóa |
| `purpose` | VARCHAR(20) | NOT NULL; CHECK IN ('CORE_PROCESSING','STUDENT_CODE','CHAT_HISTORY') | — | — | — |
| `policy_version` | VARCHAR(20) | NOT NULL; UNIQUE (user_id, purpose, policy_version) | UNIQUE (user_id, purpose, policy_version) | — | — |
| `granted_at` | TIMESTAMPTZ | NOT NULL | — | — | — |
| `withdrawn_at` | TIMESTAMPTZ | NULL | — | — | — |
| `ip_address` | INET | NULL | — | — | — |

### `data_requests`

Yêu cầu trích xuất hoặc xóa/ẩn danh hóa dữ liệu cá nhân (U04, QT12). Theo API-14: tệp export lưu tối đa 7 ngày; URL tải có chữ ký hiệu lực tối đa 24 giờ và không vượt quá export_expires_at. Worker xử lý DELETE theo QT12; bằng chứng theo D05, nhật ký theo D06 và tin nhắn theo D15.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `user_id` | UUID | NOT NULL; UNIQUE (user_id, kind) WHERE status IN ('PENDING','PROCESSING') | UNIQUE ux_data_requests_open (user_id, kind) WHERE status IN ('PENDING','PROCESSING') | users.id | RESTRICT |
| `kind` | VARCHAR(10) | NOT NULL; CHECK IN ('EXPORT','DELETE') | — | — | — |
| `status` | VARCHAR(12) | NOT NULL; DEFAULT 'PENDING'; CHECK IN ('PENDING','PROCESSING','DONE','REJECTED') | INDEX idx_data_requests_status (status, requested_at) | — | — |
| `requested_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `processed_at` | TIMESTAMPTZ | NULL | — | — | — |
| `export_file_key` | VARCHAR(255) | NULL; khóa tệp xuất trên kho lưu trữ đối tượng | — | — | — |
| `export_expires_at` | TIMESTAMPTZ | NULL; hạn lưu tệp xuất tối đa 7 ngày; URL tải có chữ ký tối đa 24 giờ và không vượt quá mốc này (API-14) | — | — | — |
| `reject_reason` | TEXT | NULL; bắt buộc khi REJECTED (CHECK) | — | — | — |

### `staff_role_requests`

Yêu cầu cấp vai trò Cán bộ, giảng viên chờ Quản trị viên duyệt, khi email trường không đủ để tự cấp (QT1, ADR-57). Không chép email; màn duyệt đọc từ users nên ẩn danh hóa không phải xử lý thêm. CHECK: PENDING khi và chỉ khi decided_at NULL.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `user_id` | UUID | NOT NULL; UNIQUE (user_id) WHERE status = 'PENDING' | UNIQUE ux_staff_role_requests_pending (user_id) WHERE status = 'PENDING'; INDEX idx_staff_role_requests_user (user_id, created_at) | users.id | RESTRICT |
| `status` | VARCHAR(10) | NOT NULL; DEFAULT 'PENDING'; CHECK IN ('PENDING','APPROVED','REJECTED') | INDEX idx_staff_role_requests_status (status, created_at) | — | — |
| `decision_reason` | VARCHAR(500) | NULL; bắt buộc khi REJECTED (CHECK) | — | — | — |
| `decided_by_id` | UUID | NULL; Quản trị viên xử lý | — | users.id | SET NULL |
| `decided_at` | TIMESTAMPTZ | NULL; khác NULL khi APPROVED hoặc REJECTED (CHECK) | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `organizer_units`

Đơn vị tổ chức trong cây Đoàn – Hội và trạng thái thẩm định lần đầu (QT2, B10, A01, ADR-55). contact_name/contact_email lưu thông tin liên hệ từ API-77; contact_user_id vẫn xác định người đại diện gửi hồ sơ.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `university_id` | UUID | NULL với đơn vị cấp ĐHĐN; CHECK chỉ YOUTH_UNION, STUDENT_ASSOCIATION, EQUIVALENT_UNIT được NULL | INDEX idx_org_units_university (university_id) | universities.id | RESTRICT |
| `parent_id` | UUID | NULL = chưa gắn cấp trên; CHECK parent_id <> id; vòng lặp do API-198 chặn | INDEX idx_org_units_parent (parent_id) | organizer_units.id | RESTRICT |
| `name` | VARCHAR(255) | NOT NULL; UNIQUE (university_id, LOWER(name)); UNIQUE (LOWER(name)) WHERE university_id IS NULL | UNIQUE (university_id, LOWER(name)); UNIQUE ux_organizer_units_udn_name (LOWER(name)) WHERE university_id IS NULL | — | — |
| `unit_type` | VARCHAR(20) | NOT NULL; CHECK IN ('CLUB','YOUTH_UNION','STUDENT_ASSOCIATION','FACULTY','UNIVERSITY','YOUTH_UNION_BRANCH','STUDENT_ASSOC_BRANCH','EQUIVALENT_UNIT') | UNIQUE ux_organizer_units_udn_root (unit_type) WHERE university_id IS NULL AND parent_id IS NULL AND status = 'APPROVED' AND unit_type IN ('YOUTH_UNION','STUDENT_ASSOCIATION') | — | — |
| `contact_user_id` | UUID | NULL khi đơn vị vừa được cấp và Chủ trì đầu tiên chưa nhận lời mời; người đại diện của đơn vị | — | users.id | RESTRICT |
| `evidence_url` | TEXT | NULL; đường dẫn minh chứng thành lập, không cùng có với evidence_file_key | — | — | — |
| `evidence_file_key` | VARCHAR(255) | NULL; khóa tệp minh chứng PDF hoặc ảnh | — | — | — |
| `evidence_file_name` | VARCHAR(255) | NULL; tên tệp gốc, có khi và chỉ khi có evidence_file_key | — | — | — |
| `logo_file_key` | VARCHAR(255) | NULL; khóa logo PNG, JPEG hoặc WebP | — | — | — |
| `status` | VARCHAR(12) | NOT NULL; DEFAULT 'PENDING'; CHECK IN ('PENDING','NEEDS_INFO','APPROVED','REJECTED') | INDEX idx_org_units_status (status, created_at) | — | — |
| `review_note` | TEXT | NULL; bắt buộc khi NEEDS_INFO/REJECTED (CHECK) | — | — | — |
| `reviewed_by_id` | UUID | NULL | — | users.id | SET NULL |
| `reviewed_at` | TIMESTAMPTZ | NULL | — | — | — |
| `submitted_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now(); lần gửi hồ sơ gần nhất, mốc tính 15 ngày tự duyệt; tính lại khi gửi lại, gắn cấp trên hoặc cấp trên được mở lại | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `contact_name` | VARCHAR(120) | NOT NULL; contactName tại API-77 | — | — | — |
| `contact_email` | VARCHAR(255) | NOT NULL; contactEmail tại API-77 | — | — | — |
| `suspended_at` | TIMESTAMPTZ | NULL = đang hoạt động; có giá trị thì status phải APPROVED và có suspended_reason (CHECK) | — | — | — |
| `suspended_reason` | TEXT | NULL; bắt buộc khi đang tạm dừng | — | — | — |
| `suspended_by_id` | UUID | NULL; Quản trị ĐHĐN tạm dừng đơn vị | — | users.id | SET NULL |

### `organizer_members`

Thành viên Ban Tổ Chức của đơn vị với vai trò Chủ trì / Cộng tác viên (QT2, B10).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `organizer_unit_id` | UUID | NOT NULL; PK (organizer_unit_id, user_id) | PK | organizer_units.id | CASCADE — bản ghi con của đơn vị |
| `user_id` | UUID | NOT NULL | INDEX idx_org_members_user (user_id) | users.id | RESTRICT |
| `role` | VARCHAR(12) | NOT NULL; CHECK IN ('LEAD','COLLABORATOR'); dịch vụ bảo đảm luôn còn ≥ 1 LEAD | — | — | — |
| `added_by_id` | UUID | NULL | — | users.id | SET NULL |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `revoked_at` | TIMESTAMPTZ | NULL; thu hồi quyền thay vì xóa để giữ lịch sử | — | — | — |

### `competition_organizers`

Vai trò Ban Tổ Chức trong từng cuộc thi, gắn với tài khoản cá nhân (B10, N14, QT2). Chủ trì đơn vị sở hữu có quyền trên mọi cuộc thi dù không có dòng ở đây; Cộng tác viên đơn vị chỉ có quyền khi có dòng còn hiệu lực. Rời đơn vị hoặc bị hạ vai trò ở đơn vị thì các dòng thuộc cuộc thi của đơn vị đổi theo trong cùng giao dịch.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `competition_id` | UUID | NOT NULL; PK (competition_id, user_id) — mỗi người một vai trò trong một cuộc thi | PK | competitions.id | CASCADE — bản ghi con của cuộc thi |
| `user_id` | UUID | NOT NULL | INDEX idx_competition_organizers_user (user_id) | users.id | RESTRICT |
| `role` | VARCHAR(12) | NOT NULL; CHECK IN ('LEAD','COLLABORATOR') | — | — | — |
| `added_by_id` | UUID | NULL | — | users.id | SET NULL |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `revoked_at` | TIMESTAMPTZ | NULL; thu hồi quyền thay vì xóa để giữ lịch sử | — | — | — |

### `invitations`

Lời mời dùng một lần có thời hạn cho Giám khảo, Cố vấn, thành viên BTC của đơn vị và BTC của từng cuộc thi (COMPETITION_STAFF, T-438) (B06, B10, B11). Lời mời JUDGE/MENTOR ở trạng thái ACCEPTED là căn cứ cấp vai trò Giám khảo/Cố vấn của người nhận (accepted_by_id) trong cuộc thi (N14); BTC rút vai trò bằng cách chuyển ACCEPTED → REVOKED, mời lại bằng lời mời mới (D21).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `kind` | VARCHAR(20) | NOT NULL; CHECK IN ('JUDGE','MENTOR','ORGANIZER_MEMBER','COMPETITION_STAFF') | — | — | — |
| `competition_id` | UUID | NULL; bắt buộc với JUDGE/MENTOR/COMPETITION_STAFF (CHECK) | — | competitions.id | CASCADE — lời mời theo cuộc thi |
| `organizer_unit_id` | UUID | NULL; bắt buộc với ORGANIZER_MEMBER (CHECK đúng một trong hai đích) | — | organizer_units.id | CASCADE |
| `email` | VARCHAR(255) | NOT NULL; chữ thường; cho phép email ngoài ĐHĐN với Giám khảo | — | — | — |
| `member_role` | VARCHAR(12) | NULL; CHECK IN ('LEAD','COLLABORATOR'); bắt buộc với ORGANIZER_MEMBER và COMPETITION_STAFF, NULL với loại khác | — | — | — |
| `token_hash` | CHAR(64) | NOT NULL; UNIQUE; SHA-256 của token trong đường dẫn | UNIQUE | — | — |
| `status` | VARCHAR(10) | NOT NULL; DEFAULT 'PENDING'; CHECK IN ('PENDING','ACCEPTED','EXPIRED','REVOKED'); UNIQUE (kind, COALESCE(competition_id, organizer_unit_id), LOWER(email)) WHERE status = 'PENDING'; ACCEPTED → REVOKED khi BTC rút Giám khảo/Cố vấn (API-168, D21); UNIQUE (kind, competition_id, accepted_by_id) WHERE status = 'ACCEPTED' AND kind IN ('JUDGE','MENTOR'): mỗi người giữ tối đa một vai trò mỗi loại trong một cuộc thi | UNIQUE ux_invitations_pending (kind, COALESCE(competition_id, organizer_unit_id), LOWER(email)) WHERE status = 'PENDING'; UNIQUE ux_invitations_scope_accepted (kind, competition_id, accepted_by_id) WHERE status = 'ACCEPTED' AND kind IN ('JUDGE','MENTOR') | — | — |
| `expires_at` | TIMESTAMPTZ | NOT NULL; mặc định created_at + 7 ngày | INDEX idx_invitations_expiry (status, expires_at) | — | — |
| `invited_by_id` | UUID | NOT NULL | — | users.id | RESTRICT |
| `accepted_by_id` | UUID | NULL | — | users.id | SET NULL |
| `accepted_at` | TIMESTAMPTZ | NULL | — | — | — |
| `coi_declared_at` | TIMESTAMPTZ | NULL; CHECK NULL hoặc kind = 'JUDGE'; marker riêng cho lần JUDGE gửi khai báo COI, kể cả khai báo rỗng; API-97 coiDeclared = (coi_declared_at IS NOT NULL) | — | — | — |
| `faculty_review_version` | UUID | NULL; phiên bản mới mỗi khi tập khai báo khoa thay đổi; dùng vô hiệu xác nhận cũ mà không ảnh hưởng khai báo đội không liên quan; CHECK (faculty_review_version IS NULL OR kind = 'JUDGE') | — | — | — |
| `revoked_at` | TIMESTAMPTZ | NULL; CHECK ((status = 'REVOKED') = (revoked_at IS NOT NULL)) | — | — | — |
| `revoked_by_id` | UUID | NULL; thành viên BTC đã thu hồi lời mời hoặc rút vai trò (D21) | — | users.id | SET NULL |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `competitions`

Cuộc thi khởi tạo từ 3 biểu mẫu; điều kiện đội và đề bài Phiên ghép đội (B01, B02, QT3, QT10). Cấu hình mentoring và mốc hẹn/đã công bố kết quả nằm trên rounds theo API-94/API-104; không lưu trùng trên competitions. eligibility_summary, prize_structure và contact_email phục vụ thông tin công khai G02/SC-02; contact_email không cấp quyền nào (T-440). Giữ index (status, organizer_unit_id); chỉ tối ưu sau EXPLAIN/workload thực tế.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `organizer_unit_id` | UUID | NOT NULL; đơn vị phải APPROVED (kiểm ở dịch vụ, QT2) | INDEX idx_competitions_status_unit (status, organizer_unit_id) | organizer_units.id | RESTRICT — QT12 |
| `slug` | VARCHAR(120) | NOT NULL; UNIQUE; dùng ở /competitions/[slug] | UNIQUE | — | — |
| `title` | VARCHAR(255) | NOT NULL | — | — | — |
| `template` | VARCHAR(25) | NOT NULL; CHECK IN ('HACKATHON_48H','STARTUP_3_ROUNDS','DIGITAL_TRANSFORMATION') | — | — | — |
| `status` | VARCHAR(20) | NOT NULL; DEFAULT 'DRAFT'; CHECK IN ('DRAFT','PUBLISHED','JUDGING','RESULTS_STAGED','RESULTS_PUBLISHED','ARCHIVED') | — | — | — |
| `field` | VARCHAR(50) | NULL; lĩnh vực để lọc (G01) | INDEX idx_competitions_field (field) | — | — |
| `registration_deadline` | TIMESTAMPTZ | NOT NULL; lưu UTC, hiển thị GMT+7 | INDEX idx_competitions_reg_deadline (registration_deadline) | — | — |
| `min_team_size` | SMALLINT | NOT NULL; CHECK (min_team_size >= 1) | — | — | — |
| `max_team_size` | SMALLINT | NOT NULL; CHECK (max_team_size >= min_team_size) — QT3 | — | — | — |
| `min_universities` | SMALLINT | NOT NULL; DEFAULT 1 (không bắt buộc liên trường, BTC bật >= 2 khi cần); CHECK (min_universities >= 1) — tiêu chí liên trường QT3; CHECK (min_universities <= max_team_size) | — | — | — |
| `rules_file_key` | VARCHAR(255) | NULL; tệp thể lệ PDF | — | — | — |
| `banner_file_key` | VARCHAR(255) | NULL; khóa ảnh bìa PNG, JPEG hoặc WebP | — | — | — |
| `theme_color` | VARCHAR(7) | NULL; CHECK dạng #rrggbb; NULL dùng màu mặc định | — | — | — |
| `logo_file_key` | VARCHAR(255) | NULL; khóa logo PNG, JPEG hoặc WebP | — | — | — |
| `prize_emblem` | VARCHAR(10) | NOT NULL; DEFAULT 'NONE'; CHECK IN ('NONE','MEDAL','CUP') | — | — | — |
| `prize_image_file_key` | VARCHAR(255) | NULL; khóa ảnh giải thưởng BTC tự tải, dùng thay prize_emblem | — | — | — |
| `results_background_file_key` | VARCHAR(255) | NULL; khóa ảnh nền trang kết quả do BTC tự thiết kế | — | — | — |
| `drop_prompt` | TEXT | NULL; đề bài Phiên ghép đội | — | — | — |
| `drop_prompt_questions` | JSONB | NOT NULL; DEFAULT '[]'; mảng câu hỏi gợi mở soạn sẵn (N03) | — | — | — |
| `created_by_id` | UUID | NOT NULL | — | users.id | RESTRICT |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | INDEX idx_competitions_created_at_stats (created_at) | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `eligibility_summary` | TEXT | NULL; tóm tắt điều kiện tham gia (G02, SC-02) | — | — | — |
| `prize_structure` | TEXT | NULL; cơ cấu giải thưởng (G02, SC-02) | — | — | — |
| `contact_email` | VARCHAR(254) | NULL; email liên hệ hiện công khai (G02, SC-02); CHECK có đúng một @ và không có khoảng trắng | — | — | — |
| `council_required` | BOOLEAN | NOT NULL DEFAULT false, bật cho cuộc thi mới | — | — | — |

### `rounds`

Vòng thi; hạn nộp theo giờ máy chủ, gia hạn 24 giờ tối đa 1 lần, hạn chấm (QT7, QT9, B04). mentoring_enabled và mentor_sessions_per_team là cấu hình của vòng tại API-94. API-104 ghi results_publish_at khi hẹn giờ; công bố thành công ghi results_published_at cùng transaction kết quả, audit và Outbox, không ghi đè lịch vòng khác.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `competition_id` | UUID | NOT NULL; UNIQUE (competition_id, seq) | UNIQUE (competition_id, seq) | competitions.id | RESTRICT — QT12 |
| `seq` | SMALLINT | NOT NULL; CHECK (seq >= 1) | — | — | — |
| `name` | VARCHAR(120) | NOT NULL | — | — | — |
| `status` | VARCHAR(10) | NOT NULL; DEFAULT 'UPCOMING'; CHECK IN ('UPCOMING','OPEN','CLOSED','JUDGING','DONE') | INDEX idx_rounds_status_deadline (status, submission_deadline) | — | — |
| `opens_at` | TIMESTAMPTZ | NOT NULL | — | — | — |
| `submission_deadline` | TIMESTAMPTZ | NOT NULL; CHECK (submission_deadline > opens_at) | — | — | — |
| `closed_at` | TIMESTAMPTZ | NULL; thời điểm chuyển sang CLOSED, xóa khi mở lại — QT7 | — | — | — |
| `extension_count` | SMALLINT | NOT NULL; DEFAULT 0; CHECK (extension_count BETWEEN 0 AND 1) — QT7 | — | — | — |
| `judging_deadline` | TIMESTAMPTZ | NULL; hạn chấm do BTC đặt (QT9) | — | — | — |
| `mentor_sessions_per_team` | SMALLINT | NULL; hạn mức buổi cố vấn mỗi đội (B06); CHECK (> 0) | — | — | — |
| `mentoring_enabled` | BOOLEAN | NOT NULL; DEFAULT FALSE; API-94 cấu hình theo vòng (B06) | — | — | — |
| `results_publish_at` | TIMESTAMPTZ | NULL; thời điểm hẹn công bố kết quả của vòng theo API-104, Worker thực thi (B09) | — | — | — |
| `staged_scoring_digest` | VARCHAR(64) | NULL; API-102 lưu SHA-256 của rubric và điểm đủ điều kiện khi lưu dự thảo | — | — | — |
| `results_published_at` | TIMESTAMPTZ | NULL; ghi giờ máy chủ khi công bố kết quả vòng thành công, cùng transaction kết quả/audit/Outbox | — | — | — |
| `chair_id` | UUID | Trưởng BGK | — | users.id | RESTRICT — QT12 |
| `draft_author_id` | UUID | Người lập dự thảo | — | users.id | RESTRICT — QT12 |
| `council_version` | INTEGER | NOT NULL DEFAULT 0 | — | — | — |
| `council_state` | VARCHAR(20) | DRAFT, PENDING_APPROVAL, RETURNED, APPROVED | — | — | — |
| `council_reason` | TEXT | Giải trình nội bộ | — | — | — |
| `return_reason` | TEXT | Lý do trả lại | — | — | — |
| `approved_at` | TIMESTAMPTZ | Thời điểm duyệt | — | — | — |
| `approved_digest` | VARCHAR(64) | Phiên bản nội dung khi trình và xác nhận | — | — | — |

### `rubric_criteria`

Bộ 3–5 tiêu chí chấm thang 1–10 kèm thứ tự ưu tiên phá hòa (QT9, B01). idx_rubric_competition có thể trùng tiền tố UNIQUE (competition_id, tie_break_priority); giữ nguyên, chỉ tối ưu sau EXPLAIN/workload thực tế.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `competition_id` | UUID | NOT NULL | INDEX idx_rubric_competition (competition_id) | competitions.id | CASCADE — tiêu chí đã dùng được giữ bởi score_items RESTRICT |
| `name` | VARCHAR(120) | NOT NULL | — | — | — |
| `description` | TEXT | NULL; mô tả chuẩn đánh giá | — | — | — |
| `tie_break_priority` | SMALLINT | NOT NULL; UNIQUE (competition_id, tie_break_priority); 1 = ưu tiên cao nhất | UNIQUE (competition_id, tie_break_priority) | — | — |
| `display_order` | SMALLINT | NOT NULL; số lượng 3–5 tiêu chí kiểm ở dịch vụ | — | — | — |

### `teams`

Đội dự thi; trạng thái liên trường, nguồn hình thành, mảng đang cần tìm, mã mời (U05, U06, QT3).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK; UNIQUE (id, competition_id) — đích FK ghép cùng cuộc thi | — | — |
| `competition_id` | UUID | NOT NULL | INDEX idx_teams_competition_status (competition_id, status) | competitions.id | RESTRICT — QT12 |
| `name` | VARCHAR(120) | NOT NULL; UNIQUE (competition_id, LOWER(name)) | UNIQUE (competition_id, LOWER(name)) | — | — |
| `status` | VARCHAR(10) | NOT NULL; DEFAULT 'RECRUITING'; CHECK IN ('RECRUITING','ELIGIBLE','WITHDRAWN'); tính lại trong giao dịch khi đổi thành viên (QT3) | — | — | — |
| `source` | VARCHAR(15) | NOT NULL; CHECK IN ('DIRECT','DROP_SESSION','FEED','RESEARCH') | INDEX idx_teams_created_source_stats (created_at, source) | — | — |
| `needed_axis` | VARCHAR(20) | NULL; CHECK IN ('TECH_DATA','BUSINESS_MODEL','PEOPLE_EXPERIENCE','OPERATIONS_POLICY'); mảng đang cần tìm | — | — | — |
| `invite_code` | CHAR(6) | NULL; Crockford Base32: CHECK (invite_code ~ '^[0-9A-HJKMNP-TV-Z]{6}$'); Worker đặt NULL khi hết hạn/thu hồi/đủ người/khóa nộp | UNIQUE ux_teams_invite_code_active (invite_code) WHERE invite_code IS NOT NULL | — | — |
| `invite_link_token_hash` | CHAR(64) | NULL; SHA-256 token đường dẫn mời 128 bit | UNIQUE ux_teams_invite_link (invite_link_token_hash) WHERE invite_link_token_hash IS NOT NULL | — | — |
| `invite_expires_at` | TIMESTAMPTZ | NULL; CHECK ((invite_code IS NULL) OR (invite_expires_at IS NOT NULL)); mặc định + 7 ngày | — | — | — |
| `created_from_room_id` | UUID | NULL | — | drop_rooms.id | SET NULL |
| `created_from_feed_connection_id` | UUID | NULL | — | feed_connections.id | SET NULL |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `project_summary` | TEXT | NULL cho đội hiện hữu; bắt buộc có tóm tắt khi chuyển sang NCKH | — | — | — |

### `team_members`

Thành viên đội; chụp trường lúc gia nhập để kiểm liên trường; mỗi người một đội đang hoạt động mỗi cuộc thi (QT3, U06). Dịch vụ khóa dòng teams trước khi thêm/bớt thành viên hoặc chuyển trưởng nhóm; kiểm sĩ số, cập nhật left_at/role và tính lại RECRUITING/ELIGIBLE trong cùng transaction. Khi chuyển trưởng nhóm, hạ vai trò cũ trước khi nâng vai trò mới trong transaction; trước commit đội đang hoạt động phải còn đúng một LEADER. Khi API-159 chuyển RECRUITING/ELIGIBLE sang WITHDRAWN trước lần nộp chính thức, đặt left_at = now() cho toàn bộ thành viên còn hoạt động trong cùng transaction khóa đội, vô hiệu hóa mã mời/đường dẫn mời và giữ lịch sử. Các partial unique theo left_at IS NULL được giải phóng; đội WITHDRAWN không phải giữ LEADER đang hoạt động.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `team_id` | UUID | NOT NULL; UNIQUE (team_id, user_id) WHERE left_at IS NULL; FK (team_id, competition_id) → teams(id, competition_id) MATCH SIMPLE ON DELETE CASCADE; thay FK đơn team_id; ô Khóa ngoại chỉ dẫn đích, không tạo thêm FK đơn tại dòng này | UNIQUE ux_team_members_active (team_id, user_id) WHERE left_at IS NULL; INDEX idx_team_members_stats (team_id, left_at, university_id) | teams.id | CASCADE — áp dụng cho FK ghép tại dòng này |
| `competition_id` | UUID | NOT NULL; sao từ teams; UNIQUE (competition_id, user_id) WHERE left_at IS NULL; lấy từ teams trong transaction; FK ghép trên team_id bảo đảm cùng cuộc thi | UNIQUE ux_one_team_per_competition (competition_id, user_id) WHERE left_at IS NULL | competitions.id | RESTRICT |
| `user_id` | UUID | NOT NULL | INDEX idx_team_members_user (user_id) | users.id | RESTRICT |
| `university_id` | UUID | NOT NULL; trường tại thời điểm gia nhập (QT3) | — | universities.id | RESTRICT |
| `role` | VARCHAR(10) | NOT NULL; CHECK IN ('LEADER','MEMBER'); đúng một LEADER đang hoạt động mỗi đội; partial unique chỉ bảo đảm tối đa một LEADER; dịch vụ bảo đảm luôn có một LEADER của đội đang hoạt động trước commit | UNIQUE ux_team_one_leader (team_id) WHERE role = 'LEADER' AND left_at IS NULL | — | — |
| `joined_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `left_at` | TIMESTAMPTZ | NULL khi còn hoạt động; API-159 đặt now() cho toàn bộ thành viên đang hoạt động trong cùng transaction chuyển đội sang WITHDRAWN trước lần nộp chính thức; giữ lịch sử | — | — | — |
| `removed_by_id` | UUID | NULL; Trưởng nhóm loại thành viên | — | users.id | SET NULL |

### `team_recruitments`

Tin tuyển thành viên công khai của đội; mỗi đội tối đa một tin OPEN (U05). Ghi dưới khóa đội. Đội đầy thì đóng tin trong giao dịch thêm thành viên; đội rút, hết hạn đăng ký hoặc hết hạn nhận đơn được xét lại mỗi lần đọc nên API không trả tin quá hạn dù cột status còn OPEN.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `team_id` | UUID | NOT NULL | UNIQUE ux_team_recruitments_open (team_id) WHERE status = 'OPEN' | teams.id | CASCADE |
| `created_by_id` | UUID | NOT NULL; Trưởng nhóm đăng tin | — | users.id | RESTRICT — QT12 |
| `description` | VARCHAR(500) | NOT NULL; qua Cổng lọc nội dung, không chứa email, số điện thoại hoặc liên kết | — | — | — |
| `needed_axis` | VARCHAR(20) | NOT NULL; CHECK IN ('TECH_DATA','BUSINESS_MODEL','PEOPLE_EXPERIENCE','OPERATIONS_POLICY') | — | — | — |
| `slots` | SMALLINT | NOT NULL; CHECK (slots >= 1); không vượt số chỗ còn lại của đội | — | — | — |
| `apply_deadline` | TIMESTAMPTZ | NOT NULL; không sau competitions.registration_deadline | — | — | — |
| `status` | VARCHAR(10) | NOT NULL; DEFAULT 'OPEN'; CHECK IN ('OPEN','CLOSED'); CLOSED khi và chỉ khi có closed_reason và closed_at | INDEX idx_team_recruitments_status (status, created_at DESC) | — | — |
| `closed_reason` | VARCHAR(30) | NULL; CHECK IN ('CLOSED_BY_LEADER','SLOTS_FILLED','TEAM_FULL','TEAM_WITHDRAWN','REGISTRATION_CLOSED','APPLY_DEADLINE_PASSED') | — | — | — |
| `closed_at` | TIMESTAMPTZ | NULL | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `team_applications`

Đơn đăng ký vào đội qua tin tuyển; mỗi sinh viên tối đa một đơn PENDING cho mỗi đội (U06). Chỉ Trưởng nhóm và người nộp xem được.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `recruitment_id` | UUID | NOT NULL | INDEX idx_team_applications_recruitment (recruitment_id, status) | team_recruitments.id | CASCADE |
| `team_id` | UUID | NOT NULL | UNIQUE ux_team_applications_pending (team_id, applicant_id) WHERE status = 'PENDING' | teams.id | CASCADE |
| `applicant_id` | UUID | NOT NULL | INDEX idx_team_applications_applicant (applicant_id, status) | users.id | RESTRICT — QT12 |
| `message` | VARCHAR(500) | NULL; lời nhắn gửi Trưởng nhóm | — | — | — |
| `status` | VARCHAR(10) | NOT NULL; DEFAULT 'PENDING'; CHECK IN ('PENDING','ACCEPTED','REJECTED','WITHDRAWN','CANCELLED'); PENDING khi và chỉ khi decided_at IS NULL | — | — | — |
| `decided_by_id` | UUID | NULL | — | users.id | SET NULL |
| `decided_at` | TIMESTAMPTZ | NULL | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `submissions`

Hồ sơ dự thi của đội theo vòng; phiên bản chính thức cuối cùng trước hạn, hạn sửa đường dẫn 24 giờ (QT7, QT8, U08). Dịch vụ kiểm teams.competition_id = rounds.competition_id trong cùng transaction tạo/cập nhật; không nhận cặp đội/vòng khác cuộc thi. Khóa dòng submissions khi cấp version_no, tạo phiên bản và cập nhật con trỏ; không đổi phạm vi của hồ sơ đã có phiên bản. Ràng buộc đội/vòng cùng cuộc thi được kiểm ở dịch vụ trong transaction, không thêm cột competition_id. T-096 lưu trạng thái verdict và thời điểm bất biến của lần review OFFICIAL đầu có thể chứng minh; dữ liệu đã nộp trước migration là LEGACY_UNKNOWN.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `team_id` | UUID | NOT NULL; UNIQUE (team_id, round_id) | UNIQUE (team_id, round_id) | teams.id | RESTRICT |
| `round_id` | UUID | NOT NULL | INDEX idx_submissions_round_status (round_id, status) | rounds.id | RESTRICT — QT12 |
| `status` | VARCHAR(20) | NOT NULL; DEFAULT 'DRAFT'; CHECK IN ('DRAFT','SUBMITTED','LINK_FIX_REQUIRED','UNDER_REVIEW') | — | — | — |
| `current_version_no` | INTEGER | NOT NULL; DEFAULT 0; CHECK (current_version_no >= 0); 0 chỉ biểu thị chưa có phiên bản; khi > 0 dịch vụ kiểm (id, current_version_no) tồn tại trong submission_versions(submission_id, version_no) trong cùng transaction | — | — | — |
| `submitted_version_no` | INTEGER | NULL; phiên bản nộp chính thức cuối cùng trước hạn — phiên bản được chấm; khi khác NULL phải >= 1 và tồn tại trong submission_versions của chính bài nộp; dịch vụ kiểm trước khi commit, không tham chiếu phiên bản 0 | — | — | — |
| `submitted_at` | TIMESTAMPTZ | NULL; so với hạn bằng đồng hồ máy chủ | — | — | — |
| `submitted_by_id` | UUID | NULL; chỉ Trưởng nhóm | — | users.id | RESTRICT |
| `link_fix_deadline` | TIMESTAMPTZ | NULL; = thời điểm thông báo + 24 giờ (QT8) | — | — | — |
| `official_link_check` | JSONB | NULL; kết quả kiểm tra chính thức {version, links, expiredAt?}; version khớp submitted_version_no khi dùng kết quả (QT8) | — | — | — |
| `review_verdict` | VARCHAR(20) | NULL; CHECK IN ('OK','NEEDS_ATTENTION'); kết luận rà soát của BTC (B05) | — | — | — |
| `first_review_snapshot_status` | VARCHAR(20) | NOT NULL DEFAULT 'PENDING'; CHECK IN ('PENDING','SNAPSHOTTED','LEGACY_UNKNOWN','UNOBSERVABLE'); migration marks existing submitted rows LEGACY_UNKNOWN | INDEX idx_submissions_first_review_stats (first_review_snapshot_status, first_review_at) | — | — |
| `first_review_verdict` | VARCHAR(20) | NULL; immutable first verdict, CHECK IN ('OK','NEEDS_ATTENTION') when SNAPSHOTTED; NULL otherwise | — | — | — |
| `first_review_at` | TIMESTAMPTZ | NULL; first review time when SNAPSHOTTED or UNOBSERVABLE; NULL for PENDING/LEGACY_UNKNOWN | INDEX idx_submissions_first_review_stats (first_review_snapshot_status, first_review_at) | — | — |
| `review_note` | TEXT | NULL | — | — | — |
| `reviewed_by_id` | UUID | NULL | — | users.id | SET NULL (giữ kết luận khi tài khoản bị ẩn danh hóa) |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `submission_versions`

Lịch sử phiên bản nội dung biểu mẫu để khôi phục (U07, QT7). Khi tạo OFFICIAL hoặc LINK_FIX, lưu manifest bất biến trong content gồm linksSnapshot[] và filesSnapshot[{fileId, objectKey, sha256, originalName}]. objectKey ánh xạ submission_files.storage_key; các trường còn lại lấy từ id, sha256, original_name của tệp thuộc chính bài nộp. Dịch vụ kiểm cấu trúc manifest, quyền và phạm vi tệp/URL; không tin metadata do client tự khai. Nháp mới không thay đổi manifest đã chốt. LINK_FIX tạo phiên bản mới, chỉ thay liên kết lỗi trong hạn QT8 và giữ snapshot tệp; cập nhật con trỏ cùng transaction. Tạo snapshot và API-38 DELETE cùng khóa dòng submissions trước khi kiểm tham chiếu để tránh tranh chấp. BTC/Giám khảo và Worker kiểm lại liên kết đọc đúng manifest của submitted_version_no; không dùng URL/tệp nháp hiện tại thay bản chính thức. Không tạo bảng snapshot mới (D14).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `submission_id` | UUID | NOT NULL; UNIQUE (submission_id, version_no) | UNIQUE (submission_id, version_no) | submissions.id | CASCADE — lịch sử thuộc bài nộp |
| `version_no` | INTEGER | NOT NULL; CHECK (version_no >= 1) | — | — | — |
| `content` | JSONB | NOT NULL; giá trị biểu mẫu và manifest trong JSONB object; CHECK (jsonb_typeof(content) = 'object'); CHECK (source NOT IN ('OFFICIAL','LINK_FIX') OR (jsonb_typeof(content->'linksSnapshot') IS NOT DISTINCT FROM 'array' AND jsonb_typeof(content->'filesSnapshot') IS NOT DISTINCT FROM 'array')); dịch vụ kiểm mỗi filesSnapshot có fileId, objectKey, sha256, originalName và đúng phạm vi bài nộp; OFFICIAL/LINK_FIX bất biến sau khi tạo | — | — | — |
| `source` | VARCHAR(15) | NOT NULL; CHECK IN ('AUTOSAVE','MANUAL','LOCAL_RECOVERY','OFFICIAL','LINK_FIX','DROP_TAKEAWAY') | — | — | — |
| `created_by_id` | UUID | NOT NULL | — | users.id | RESTRICT |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | INDEX idx_submission_versions_time (submission_id, created_at DESC) | — | — |

### `submission_links`

Đường dẫn tài liệu của bài nộp và kết quả kiểm tra công khai phía máy chủ chống SSRF (QT8, N08). Dữ liệu hiện tại phục vụ soạn nháp; khi tạo OFFICIAL/LINK_FIX, lưu linksSnapshot[] trong submission_versions.content. Worker kiểm lại và người chấm dùng snapshot của phiên bản chính thức; không lấy URL nháp thay thế. LINK_FIX chỉ sửa liên kết lỗi trong hạn và tạo snapshot mới (D14).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `submission_id` | UUID | NOT NULL; UNIQUE (submission_id, field_key) | UNIQUE (submission_id, field_key) | submissions.id | CASCADE |
| `field_key` | VARCHAR(50) | NOT NULL; khóa trường trong biểu mẫu | — | — | — |
| `url` | TEXT | NOT NULL; CHECK (url LIKE 'https://%') | — | — | — |
| `host` | VARCHAR(255) | NOT NULL; phải thuộc danh sách tên miền cho phép | — | — | — |
| `check_status` | VARCHAR(15) | NOT NULL; DEFAULT 'PENDING'; CHECK IN ('PENDING','PUBLIC_OK','PRIVATE','BLOCKED_DOMAIN','UNREACHABLE') | INDEX idx_submission_links_status (check_status) | — | — |
| `failure_reason` | VARCHAR(100) | NULL; kèm hướng dẫn khắc phục khi trả API | — | — | — |
| `checked_at` | TIMESTAMPTZ | NULL | — | — | — |
| `rechecked_before_judging_at` | TIMESTAMPTZ | NULL; lần kiểm lại trước khi chấm | — | — | — |

### `submission_files`

Tệp dự thi (v1.0) lưu tách biệt mã nguồn, đã kiểm chữ ký tệp và cấu trúc PDF (N09, ADR-53). filesSnapshot trong submission_versions.content của mọi phiên bản OFFICIAL/LINK_FIX giữ fileId, objectKey (= storage_key), sha256, originalName (= original_name). API-38 DELETE khóa submissions cùng quy ước tạo snapshot, kiểm tham chiếu trong transaction; tệp thuộc bất kỳ manifest OFFICIAL/LINK_FIX nào chỉ được ghi removed_at (rời hồ sơ và các lần nộp sau), không xóa bản ghi hoặc tệp vật lý. Tệp không được các phiên bản này tham chiếu vẫn theo hợp đồng API-38: 204 sau khi xóa đồng bộ bản ghi và tệp vật lý. Hành vi CASCADE từ bài nộp và dọn tệp qua Outbox không được dùng để bỏ qua bảo vệ manifest.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `submission_id` | UUID | NOT NULL | INDEX idx_submission_files_submission (submission_id) | submissions.id | CASCADE — xóa tệp vật lý qua outbox_events |
| `storage_key` | VARCHAR(255) | NOT NULL; UNIQUE; tên ngẫu nhiên trên kho S3/R2 | UNIQUE | — | — |
| `original_name` | VARCHAR(255) | NOT NULL | — | — | — |
| `mime_type` | VARCHAR(100) | NOT NULL; CHECK IN ('application/pdf','application/vnd.openxmlformats-officedocument.presentationml.presentation','image/png','image/jpeg'); theo magic bytes | — | — | — |
| `size_bytes` | BIGINT | NOT NULL; CHECK (size_bytes BETWEEN 1 AND 20971520) | — | — | — |
| `sha256` | CHAR(64) | NOT NULL | — | — | — |
| `scan_status` | VARCHAR(10) | NOT NULL; DEFAULT 'PENDING'; CHECK IN ('PENDING','CLEAN','INFECTED'); chỉ cho xem khi CLEAN | — | — | — |
| `uploaded_by_id` | UUID | NOT NULL | — | users.id | RESTRICT |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `removed_at` | TIMESTAMPTZ | Đội bỏ tệp đã nằm trong một lần nộp chính thức (T-117); NULL là tệp còn trong hồ sơ | — | — | — |

### `judge_assignments`

Phân công Giám khảo cho bài nộp; tối thiểu 2 người mỗi bài, có hạn chấm và phân công thay thế (QT9, B07). Dịch vụ suy ra round_id từ submissions và competition_id từ rounds, kiểm đội cùng cuộc thi trong transaction. Phân công/thay thế/khóa điểm kiểm lại COI và quan hệ cố vấn. T-062 thống nhất thứ tự khóa competition → organizer member/unit → invitation → team/member → assignment/score → audit/outbox; các writer COI, roster, mentor booking, assignment và score dùng chung khóa competition.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `competition_id` | UUID | NOT NULL | INDEX idx_judge_assign_comp_round (competition_id, round_id) | competitions.id | RESTRICT |
| `round_id` | UUID | NOT NULL | — | rounds.id | RESTRICT |
| `submission_id` | UUID | NOT NULL; UNIQUE (submission_id, judge_id) WHERE status <> 'REPLACED' | UNIQUE ux_assignment_active (submission_id, judge_id) WHERE status <> 'REPLACED' | submissions.id | RESTRICT |
| `judge_id` | UUID | NOT NULL; không có judge_conflicts và không từng cố vấn đội (kiểm trong giao dịch) | INDEX idx_judge_assignments_judge (judge_id, status) | users.id | RESTRICT |
| `status` | VARCHAR(12) | NOT NULL; DEFAULT 'ASSIGNED'; CHECK IN ('ASSIGNED','IN_PROGRESS','LOCKED','REPLACED') | — | — | — |
| `due_at` | TIMESTAMPTZ | NULL; hạn chấm | — | — | — |
| `assigned_by_id` | UUID | NOT NULL | — | users.id | RESTRICT |
| `replaced_by_id` | UUID | NULL; phân công thay thế khi quá hạn | — | judge_assignments.id | SET NULL |
| `assigned_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `judge_conflicts`

Khai báo xung đột lợi ích của Giám khảo với đội hoặc khoa (J01, QT9).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `competition_id` | UUID | NOT NULL | INDEX idx_judge_conflicts (competition_id, judge_id) | competitions.id | CASCADE |
| `judge_id` | UUID | NOT NULL | INDEX idx_judge_conflicts_judge (judge_id) | users.id | RESTRICT |
| `team_id` | UUID | NULL; FK (team_id, competition_id) → teams(id, competition_id) MATCH SIMPLE ON DELETE CASCADE; thay FK đơn team_id; ô Khóa ngoại chỉ dẫn đích, không tạo thêm FK đơn tại dòng này; NULL vẫn hợp lệ cho COI theo khoa; competition_id có FK riêng | — | teams.id | CASCADE — áp dụng cho FK ghép tại dòng này |
| `kind` | VARCHAR(20) | NOT NULL; CHECK IN ('SAME_FACULTY','SUPERVISOR','OTHER') | — | — | — |
| `faculty` | VARCHAR(150) | NULL; CHECK (team_id IS NOT NULL OR faculty IS NOT NULL) | — | — | — |
| `reason` | TEXT | NOT NULL | — | — | — |
| `declared_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `judge_faculty_reviews`

Lịch sử xác nhận COI theo khoa cho từng cặp competition/judge/team (T-062, QT9/QT12). Lưu reviewer/time, lý do/căn cứ tối thiểu, faculty_review_version và membership IDs đã kiểm. CLEARED chỉ hợp lệ khi reviewed_member_ids bao phủ roster hoạt động; roster_member_ids là snapshot để phát hiện mọi thay đổi kể cả rời rồi gia nhập lại. API-97, API-98/99 và API-110–113 chỉ dùng trạng thái khi version và snapshot hiện tại còn khớp. Lịch sử chỉ thêm, không cập nhật/xóa.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 | PK | — | — |
| `competition_id` | UUID | NOT NULL | INDEX idx_judge_faculty_reviews_latest (competition_id, judge_id, team_id, reviewed_at) | competitions.id | RESTRICT |
| `judge_id` | UUID | NOT NULL | INDEX idx_judge_faculty_reviews_latest (competition_id, judge_id, team_id, reviewed_at) | users.id | RESTRICT |
| `team_id` | UUID | NOT NULL; composite FK (team_id, competition_id) → teams(id, competition_id) | INDEX idx_judge_faculty_reviews_latest (competition_id, judge_id, team_id, reviewed_at) | teams.id + competition_id | RESTRICT |
| `status` | VARCHAR(10) | NOT NULL; CHECK IN ('CONFLICT','CLEARED') | — | — | — |
| `reason` | VARCHAR(500) | NOT NULL; không ghi dữ liệu cá nhân | — | — | — |
| `evidence` | VARCHAR(500) | NOT NULL; tham chiếu/căn cứ tối thiểu, không lưu hồ sơ cá nhân | — | — | — |
| `faculty_review_version` | UUID | NOT NULL; phải khớp invitations.faculty_review_version hiện tại | — | — | — |
| `reviewed_member_ids` | UUID[] | NOT NULL; membership IDs của thành viên đã kiểm tra; CLEARED phải đúng toàn roster hoạt động | — | — | — |
| `roster_member_ids` | UUID[] | NOT NULL; snapshot toàn bộ membership IDs hoạt động tại thời điểm rà soát; dùng so sánh nguyên bộ để phát hiện đổi roster/rejoin | — | — | — |
| `reviewed_by_id` | UUID | NOT NULL | INDEX idx_judge_faculty_reviews_reviewer (reviewed_by_id, reviewed_at) | users.id | RESTRICT |
| `reviewed_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | INDEX idx_judge_faculty_reviews_latest (competition_id, judge_id, team_id, reviewed_at) | — | — |

### `scores`

Bảng điểm của một phân công; khóa sau khi nộp, chỉ BTC mở khóa kèm lý do và audit (QT9, J03, B07). Dịch vụ kiểm submission_id khớp assignment_id; khóa assignment và scores trước khi lưu/khóa/mở khóa. Trước LOCKED phải đủ đúng bộ tiêu chí của cuộc thi, kiểm lại COI và tư cách giám khảo, tính trung bình và ghi audit trong cùng transaction. Chặn sửa bảng điểm/score_items đã LOCKED nếu chưa mở khóa hợp lệ; giữ nguyên QT9–QT10. Chưa thêm UNIQUE đích/FK ghép cho cặp assignment–submission; ràng buộc phạm vi này bắt buộc ở dịch vụ.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `assignment_id` | UUID | NOT NULL; UNIQUE (1-1 với phân công) | UNIQUE | judge_assignments.id | RESTRICT |
| `submission_id` | UUID | NOT NULL; sao từ phân công để tổng hợp nhanh | INDEX idx_scores_submission (submission_id, status) | submissions.id | RESTRICT |
| `status` | VARCHAR(10) | NOT NULL; DEFAULT 'DRAFT'; CHECK IN ('DRAFT','LOCKED','UNLOCKED') | — | — | — |
| `average` | NUMERIC(4,2) | NULL; trung bình các tiêu chí, tính khi khóa trong cùng giao dịch; CHECK (average IS NULL OR average BETWEEN 1 AND 10) | — | — | — |
| `comment` | TEXT | NULL | — | — | — |
| `locked_at` | TIMESTAMPTZ | NULL | — | — | — |
| `unlocked_by_id` | UUID | NULL; chỉ BTC | — | users.id | SET NULL |
| `unlock_reason` | TEXT | NULL; CHECK (status <> 'UNLOCKED' OR unlock_reason IS NOT NULL) | — | — | — |

### `score_items`

Điểm từng tiêu chí thang 1–10, bước 0,1 (J03, QT9). Dịch vụ truy từ score → assignment → submission → round để kiểm criterion_id thuộc đúng cuộc thi, trong transaction lưu/khóa điểm; không dùng CHECK truy vấn bảng khác.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `score_id` | UUID | NOT NULL; PK (score_id, criterion_id) | PK | scores.id | CASCADE |
| `criterion_id` | UUID | NOT NULL | — | rubric_criteria.id | RESTRICT — không xóa tiêu chí đã có điểm |
| `value` | NUMERIC(3,1) | NOT NULL; CHECK (value BETWEEN 1 AND 10) | — | — | — |
| `comment` | TEXT | NULL | — | — | — |

### `competition_results`

Kết quả hai lớp theo vòng: Dự thảo/Đã công bố, Lớp 1 công khai, Lớp 2 bảo mật, lựa chọn hậu cuộc thi (QT10, B08, B09, U10). Dịch vụ kiểm round_id thuộc competition_id và đội có bài hợp lệ ở vòng đó khi lập/sửa kết quả. Công bố khóa phạm vi vòng, chuyển kết quả, ghi audit và Outbox trong một transaction (QT10); không đổi công thức xếp hạng/phá hòa.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `competition_id` | UUID | NOT NULL | INDEX idx_comp_results_comp (competition_id, status) | competitions.id | RESTRICT |
| `round_id` | UUID | NOT NULL; UNIQUE (round_id, team_id) | UNIQUE (round_id, team_id) | rounds.id | RESTRICT |
| `team_id` | UUID | NOT NULL; FK (team_id, competition_id) → teams(id, competition_id) MATCH SIMPLE ON DELETE RESTRICT; thay FK đơn team_id; ô Khóa ngoại chỉ dẫn đích, không tạo thêm FK đơn tại dòng này | INDEX idx_results_team (team_id) | teams.id | RESTRICT — áp dụng cho FK ghép tại dòng này |
| `status` | VARCHAR(10) | NOT NULL; DEFAULT 'STAGED'; CHECK IN ('STAGED','PUBLISHED'); sinh viên chỉ đọc PUBLISHED | INDEX idx_results_round_status (round_id, status) | — | — |
| `outcome` | VARCHAR(12) | NOT NULL; CHECK IN ('AWARDED','ADVANCED','ELIMINATED') | — | — | — |
| `award_title` | VARCHAR(100) | NULL; CHECK (outcome <> 'AWARDED' OR award_title IS NOT NULL) | — | — | — |
| `medal` | VARCHAR(6) | NULL; CHECK (medal IS NULL OR (medal IN ('GOLD','SILVER','BRONZE') AND outcome = 'AWARDED')); BTC chọn ở API-102, giữ khi công bố; giải cũ NULL (#359) | — | — | — |
| `average_score` | NUMERIC(4,2) | NULL; không hiển thị ở Lớp 1; CHECK (average_score IS NULL OR average_score BETWEEN 1 AND 10) | — | — | — |
| `internal_rank` | SMALLINT | NULL; nội bộ BTC; CHECK (internal_rank IS NULL OR internal_rank >= 1) | — | — | — |
| `tie_break_note` | TEXT | NULL; BTC quyết khi vẫn đồng điểm (QT9) | — | — | — |
| `public_summary` | TEXT | NULL; Lớp 1 | — | — | — |
| `council_comment` | TEXT | NULL; Lớp 2 | — | — | — |
| `certificate_key` | VARCHAR(255) | NULL; ảnh chứng nhận do Worker kết xuất (N10) | — | — | — |
| `photo_key` | VARCHAR(255) | NULL; khóa ảnh đội đạt giải; CHECK (photo_key IS NULL OR (status = 'PUBLISHED' AND outcome = 'AWARDED')) | — | — | — |
| `post_choice` | VARCHAR(16) | NOT NULL; DEFAULT 'NONE'; CHECK IN ('NONE','POST_TO_FEED','ARCHIVE_PRIVATE') | — | — | — |
| `published_at` | TIMESTAMPTZ | NULL; CHECK ((status = 'PUBLISHED') = (published_at IS NOT NULL)) | — | — | — |

### `extra_awards`

Giải phụ Chủ trì trao thêm cho một đội sau khi công bố (B09, G03). Vòng, đội và cuộc thi suy từ kết quả của đội; kết quả chính không đổi (QT10).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 | PK | — | — |
| `result_id` | UUID | NOT NULL | UNIQUE (result_id, title) | competition_results.id | CASCADE |
| `title` | VARCHAR(100) | NOT NULL; CHECK (btrim(title) <> '') | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `mentor_slots`

Khung giờ trống của Cố vấn chuyên môn (J04). round_id NULL biểu thị lịch chung của cuộc thi; khi đặt lịch chung, dịch vụ xác định vòng đang OPEN thuộc cuộc thi và ghi vào mentor_bookings.round_id. Khi slot có round_id, kiểm vòng thuộc competition_id và booking đúng vòng đó. Sửa/hủy slot dùng cùng quy ước khóa với đặt lịch. Slot đã BOOKED hoặc DONE không được đặt lại; chỉ CANCELLED giải phóng slot (Q4).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `competition_id` | UUID | NOT NULL | INDEX idx_mentor_slots_time (competition_id, starts_at) | competitions.id | RESTRICT |
| `round_id` | UUID | NULL = lịch chung cuộc thi; khi đặt lịch chung ghi vòng đang OPEN của cuộc thi vào mentor_bookings.round_id; nếu khác NULL phải thuộc competition_id (dịch vụ kiểm trong transaction) | — | rounds.id | RESTRICT |
| `mentor_id` | UUID | NOT NULL | INDEX idx_mentor_slots_mentor (mentor_id) | users.id | RESTRICT |
| `starts_at` | TIMESTAMPTZ | NOT NULL | — | — | — |
| `ends_at` | TIMESTAMPTZ | NOT NULL; CHECK (ends_at > starts_at) | — | — | — |
| `meeting_link` | VARCHAR(255) | NULL | — | — | — |
| `is_cancelled` | BOOLEAN | NOT NULL; DEFAULT FALSE; không hủy được khi đã có lịch BOOKED | — | — | — |

### `mentor_bookings`

Lịch hẹn cố vấn của đội; là cơ sở chặn phân công Giám khảo từng cố vấn đội (U09, QT9). Dịch vụ khóa dòng đội rồi slot theo thứ tự thống nhất; kiểm đội/vòng/slot cùng cuộc thi, vòng khớp slot khi có round_id, slot chưa hủy/chưa hết thời gian. Kiểm quota BOOKED + DONE của đội/vòng và ghi booking trong cùng transaction; mọi thao tác đổi booking cùng dùng khóa này. Partial unique slot_id áp dụng cho BOOKED và DONE; chỉ CANCELLED giải phóng slot. Với slot chung (mentor_slots.round_id NULL), ghi vòng đang OPEN của cuộc thi vào booking khi đặt lịch (Q4).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `slot_id` | UUID | NOT NULL; UNIQUE (slot_id) WHERE status IN ('BOOKED','DONE'); chỉ CANCELLED giải phóng slot | UNIQUE ux_mentor_booking_slot (slot_id) WHERE status IN ('BOOKED','DONE') | mentor_slots.id | RESTRICT — không xóa khung giờ đã có lịch (J04) |
| `team_id` | UUID | NOT NULL | INDEX idx_mentor_bookings_team (team_id, round_id) | teams.id | RESTRICT |
| `round_id` | UUID | NOT NULL; số buổi BOOKED/DONE ≤ rounds.mentor_sessions_per_team; với slot chung lấy vòng đang OPEN của cuộc thi tại thời điểm đặt; nếu slot gắn vòng thì phải trùng vòng của slot | — | rounds.id | RESTRICT |
| `status` | VARCHAR(10) | NOT NULL; DEFAULT 'BOOKED'; CHECK IN ('BOOKED','CANCELLED','DONE') | — | — | — |
| `booked_by_id` | UUID | NOT NULL | — | users.id | RESTRICT |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `mentor_feedbacks`

Biên bản góp ý của Cố vấn trong phân mục Góp ý cố vấn; độc lập với điểm (J05). Dịch vụ suy ra team_id từ booking và mentor_id từ slot; kiểm người gọi là mentor đó. Khóa booking, ghi feedback và chuyển DONE trong cùng transaction; UNIQUE booking_id chặn ghi hai biên bản. Giữ quan hệ cố vấn phục vụ COI.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `booking_id` | UUID | NOT NULL; UNIQUE | UNIQUE | mentor_bookings.id | CASCADE |
| `mentor_id` | UUID | NOT NULL | — | users.id | RESTRICT |
| `team_id` | UUID | NOT NULL | INDEX idx_mentor_feedbacks_team (team_id) | teams.id | RESTRICT |
| `content` | TEXT | NOT NULL | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `drop_sessions`

Phiên ghép đội 20:00 (và đợt bổ sung 20:05) gắn đề bài của một cuộc thi; hạt giống ngẫu nhiên để tái lập (QT4, N01, N02).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `competition_id` | UUID | NOT NULL; UNIQUE (competition_id, starts_at, batch) | UNIQUE (competition_id, starts_at, batch) | competitions.id | RESTRICT |
| `starts_at` | TIMESTAMPTZ | NOT NULL; 20:00 GMT+7 lưu UTC | — | — | — |
| `batch` | SMALLINT | NOT NULL; DEFAULT 0; CHECK IN (0, 1); 1 = đợt bổ sung 20:05 | — | — | — |
| `status` | VARCHAR(12) | NOT NULL; DEFAULT 'SCHEDULED'; CHECK IN ('SCHEDULED','COLLECTING','MATCHING','DISCUSSING','CHOOSING','CLOSED','POSTPONED') | INDEX idx_drop_sessions_status_start (status, starts_at) | — | — |
| `is_trial` | BOOLEAN | NOT NULL; DEFAULT FALSE; phiên thử do BTC/Admin mở ngay để demo và E2E, không tính vào thống kê (N11) | INDEX idx_drop_sessions_stats (competition_id) WHERE is_trial = FALSE | — | — |
| `prompt_snapshot` | TEXT | NOT NULL; đề bài chụp lúc mở phiên | — | — | — |
| `random_seed` | BIGINT | NULL; ghi khi ghép phòng (QT4) | — | — | — |
| `matched_at` | TIMESTAMPTZ | NULL; CHECK ghép xong ≤ 30 giây (theo dõi, không ràng buộc) | — | — | — |
| `closed_at` | TIMESTAMPTZ | NULL | — | — | — |
| `postponed_reason` | VARCHAR(50) | NULL; ví dụ NO_ROOM_MATCHED | — | — | — |

### `drop_registrations`

Đăng ký phiên của cá nhân hoặc đội (Trưởng nhóm), nội dung viết sẵn, mảng mạnh/mảng cần tìm, kết quả Cổng lọc (QT4, N01).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `session_id` | UUID | NOT NULL; UNIQUE (session_id, user_id) | UNIQUE (session_id, user_id); INDEX idx_drop_reg_session (session_id, filter_status) | drop_sessions.id | CASCADE |
| `user_id` | UUID | NOT NULL; cá nhân hoặc Trưởng nhóm | INDEX idx_drop_reg_user (user_id) | users.id | RESTRICT |
| `kind` | VARCHAR(10) | NOT NULL; CHECK IN ('INDIVIDUAL','TEAM') | — | — | — |
| `team_id` | UUID | NULL; CHECK ((kind = 'TEAM') = (team_id IS NOT NULL)); đội phải RECRUITING và còn chỗ; dịch vụ kiểm teams.competition_id = drop_sessions.competition_id trong transaction | UNIQUE ux_drop_reg_team (session_id, team_id) WHERE team_id IS NOT NULL | teams.id | RESTRICT |
| `university_id` | UUID | NOT NULL; dùng để ưu tiên khác trường | — | universities.id | RESTRICT |
| `statement` | TEXT | NOT NULL; nhận định cá nhân hoặc giới thiệu đội; CHECK (char_length(statement) <= 250) | — | — | — |
| `primary_axis` | VARCHAR(20) | NOT NULL; CHECK IN ('TECH_DATA','BUSINESS_MODEL','PEOPLE_EXPERIENCE','OPERATIONS_POLICY'); mảng mạnh (cá nhân) / mảng cần tìm (đội) | — | — | — |
| `secondary_axis` | VARCHAR(20) | NULL; CHECK IN ('TECH_DATA','BUSINESS_MODEL','PEOPLE_EXPERIENCE','OPERATIONS_POLICY'); CHECK (secondary_axis <> primary_axis) | — | — | — |
| `filter_status` | VARCHAR(10) | NOT NULL; DEFAULT 'PENDING'; CHECK IN ('PENDING','ACCEPTED','REJECTED') | — | — | — |
| `reject_reason` | TEXT[] | NULL; nguồn duy nhất của filterReasons[] tại API-46/API-47/API-49 và WS-02 (WS-02 chỉ lấy bản đăng ký của chính người nhận qua drop_participants.registration_id, không có thì []); CHECK (reject_reason IS NULL OR (reject_reason <@ ARRAY['TOO_SHORT','DUPLICATE','COPIED_PROMPT','INAPPROPRIATE','PERSONAL_INFO']::TEXT[] AND array_position(reject_reason, NULL) IS NULL)); mỗi phần tử là mã lý do hợp lệ | — | — | — |
| `confirmed_at` | TIMESTAMPTZ | NULL; xác nhận trong 2 phút đầu phiên | — | — | — |
| `has_priority` | BOOLEAN | NOT NULL; DEFAULT FALSE; ưu tiên do lần trước chưa được ghép | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `drop_rooms`

Phòng thảo luận ẩn danh 1-1 hoặc Đội–ứng viên; mốc giờ máy chủ, kết quả cuối phiên (QT4, QT5, N03, N04). Giữ metadata phòng để truy vết kết quả và kiểm toán theo D15. Không CASCADE từ phòng để xóa tin chưa đến hạn hoặc bằng chứng cần giữ.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL); UNIQUE (id, session_id) là đích FK ghép (room_id, session_id) của drop_participants | PK; UNIQUE (id, session_id) | — | — |
| `session_id` | UUID | NOT NULL | INDEX idx_drop_rooms_session (session_id, status); INDEX idx_drop_rooms_closed_stats (closed_at, session_id) | drop_sessions.id | CASCADE |
| `kind` | VARCHAR(15) | NOT NULL; CHECK IN ('ONE_ON_ONE','TEAM_CANDIDATE') | — | — | — |
| `team_id` | UUID | NULL; CHECK ((kind = 'TEAM_CANDIDATE') = (team_id IS NOT NULL)); một đội một phòng mỗi phiên; dịch vụ kiểm teams.competition_id = drop_sessions.competition_id trong transaction | UNIQUE ux_drop_room_team (session_id, team_id) WHERE team_id IS NOT NULL | teams.id | RESTRICT |
| `status` | VARCHAR(12) | NOT NULL; DEFAULT 'DISCUSSING'; CHECK IN ('DISCUSSING','CHOOSING','ENDED_EARLY','CLOSED') | — | — | — |
| `outcome` | VARCHAR(16) | NULL; CHECK IN ('TEAM_FORMED','CANDIDATE_JOINED','CONNECTION_SAVED','ENDED'); = lựa chọn thấp hơn của hai bên (QT5) | — | — | — |
| `discussion_ends_at` | TIMESTAMPTZ | NOT NULL; mở phòng + 8 phút | — | — | — |
| `choice_ends_at` | TIMESTAMPTZ | NOT NULL; discussion_ends_at + 90 giây | — | — | — |
| `prompt_cursor` | SMALLINT | NOT NULL; DEFAULT 0; câu gợi mở đã hiển thị | — | — | — |
| `created_team_id` | UUID | NULL; đội được lập từ phòng 1-1 | — | teams.id | SET NULL |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `closed_at` | TIMESTAMPTZ | NULL | — | — | — |

### `drop_participants`

Người trong phòng với bí danh; đánh dấu người có quyền quyết định (2 cá nhân, hoặc Trưởng nhóm và ứng viên) (N03, QT5). Dịch vụ kiểm registration cùng phiên của phòng, user/side và đội cùng phạm vi; chỉ người được quyền vào phòng mới tạo tư cách. Không xóa participant để né hạn lưu tin nhắn; tuân theo D15.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL); UNIQUE (id, room_id) cho FK ghép của tin nhắn/lựa chọn | PK; UNIQUE (id, room_id) | — | — |
| `session_id` | UUID | NOT NULL; UNIQUE (session_id, user_id) — mỗi người tối đa 1 phòng mỗi phiên (kể cả thành viên đội đăng ký INDIVIDUAL); phải trùng drop_rooms.session_id của phòng (FK ghép qua room_id) | UNIQUE (session_id, user_id) | drop_sessions.id | CASCADE |
| `room_id` | UUID | NOT NULL; UNIQUE (room_id, user_id); UNIQUE (room_id, alias); FK (room_id, session_id) → drop_rooms(id, session_id) ON DELETE CASCADE; thay FK đơn room_id; buộc session_id trùng phiên của phòng | UNIQUE (room_id, user_id); UNIQUE (room_id, alias) | drop_rooms.id | CASCADE |
| `user_id` | UUID | NOT NULL | INDEX idx_drop_participants_user (user_id) | users.id | RESTRICT |
| `registration_id` | UUID | NULL; NULL với thành viên đội không phải người đăng ký | — | drop_registrations.id | SET NULL |
| `side` | VARCHAR(10) | NOT NULL; CHECK IN ('SOLO','TEAM','CANDIDATE') | — | — | — |
| `alias` | VARCHAR(40) | NOT NULL; bí danh theo mảng, ví dụ 'Cú Công nghệ' | — | — | — |
| `is_decider` | BOOLEAN | NOT NULL; đúng 2 người quyết định mỗi phòng (kiểm ở dịch vụ) | — | — | — |
| `joined_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `disconnected_at` | TIMESTAMPTZ | NULL; bảo lưu vị trí 60 giây | — | — | — |
| `left_at` | TIMESTAMPTZ | NULL | — | — | — |

### `drop_messages`

Tin nhắn trong phòng (người dùng hoặc 'Hệ thống'), cờ ghim cho Thẻ tổng kết, xóa sau 90 ngày (N03, QT12). MATCH SIMPLE cho phép participant_id NULL ở tin SYSTEM_PROMPT/SYSTEM_NOTICE; giữ FK room_id và CHECK kind hiện có, không thêm sender_type. Dịch vụ suy ra participant từ phiên đăng nhập và room_id, không tin ID người gửi do client cung cấp. Xóa theo purge_after của từng tin (created_at + 90 ngày), theo D15. FK tới phòng và người tham gia là RESTRICT: còn tin nhắn thì không xóa được phòng, người tham gia hay phiên, để không mất tin chưa đến hạn hoặc bằng chứng đang bị báo cáo (QT11); Worker xóa tin theo purge_after trước.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `room_id` | UUID | NOT NULL | INDEX idx_drop_messages_room_time (room_id, created_at) | drop_rooms.id | RESTRICT |
| `participant_id` | UUID | NULL; NULL = tin 'Hệ thống'; CHECK ((kind = 'USER') = (participant_id IS NOT NULL)); FK (participant_id, room_id) → drop_participants(id, room_id) MATCH SIMPLE ON DELETE RESTRICT; thay FK đơn participant_id; ô Khóa ngoại chỉ dẫn đích, không tạo thêm FK đơn tại dòng này | — | drop_participants.id | RESTRICT — áp dụng cho FK ghép tại dòng này |
| `kind` | VARCHAR(15) | NOT NULL; CHECK IN ('USER','SYSTEM_PROMPT','SYSTEM_NOTICE') | — | — | — |
| `body` | TEXT | NOT NULL; CHECK (char_length(body) <= 1000) | — | — | — |
| `is_pinned` | BOOLEAN | NOT NULL; DEFAULT FALSE | — | — | — |
| `pii_flagged` | BOOLEAN | NOT NULL; DEFAULT FALSE; bộ lọc cảnh báo thông tin cá nhân | — | — | — |
| `is_hidden` | BOOLEAN | NOT NULL; DEFAULT FALSE; tạm ẩn khi đủ ngưỡng báo cáo (QT11) | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | INDEX idx_drop_messages_created_stats (created_at) | — | — |
| `purge_after` | TIMESTAMPTZ | NOT NULL; created_at + 90 ngày (QT12); Worker dọn theo purge_after, bỏ qua tin nhắn có moderation_reports.status IN ('OPEN','AUTO_HIDDEN'); không xóa metadata drop_rooms (D15) | INDEX idx_drop_messages_purge (purge_after) | — | — |

### `drop_reveal_choices`

Lựa chọn cuối phiên của người quyết định; không lộ cho bên kia (QT5, N04). Dịch vụ kiểm participant thuộc người gọi và is_decider = TRUE, khóa phòng và kiểm hạn chọn khi ghi; Worker chốt kết quả dùng cùng khóa phòng. Không trả lựa chọn riêng của bên kia (QT5).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `room_id` | UUID | NOT NULL; PK (room_id, participant_id) | PK | drop_rooms.id | CASCADE |
| `participant_id` | UUID | NOT NULL; phải is_decider = TRUE; FK (participant_id, room_id) → drop_participants(id, room_id) MATCH SIMPLE ON DELETE CASCADE; thay FK đơn participant_id; ô Khóa ngoại chỉ dẫn đích, không tạo thêm FK đơn tại dòng này | — | drop_participants.id | CASCADE — áp dụng cho FK ghép tại dòng này |
| `choice` | VARCHAR(16) | NOT NULL; CHECK IN ('REVEAL','SAVE_CONNECTION','END'); thứ tự REVEAL > SAVE_CONNECTION > END, không chọn = END | — | — | — |
| `chosen_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `saved_connections`

Kênh kết nối ẩn danh 7 ngày sau phiên khi kết quả là Lưu kết nối (QT5, N04). Dịch vụ kiểm room có outcome CONNECTION_SAVED và xác định hai bên hợp lệ theo QT5; giữ RESTRICT tới phòng. Hết hạn gửi tin không đồng nghĩa được xóa lịch sử ngay; purge tin theo D15 và giữ metadata phòng để truy vết.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `room_id` | UUID | NOT NULL; UNIQUE | UNIQUE | drop_rooms.id | RESTRICT |
| `status` | VARCHAR(10) | NOT NULL; DEFAULT 'OPEN'; CHECK IN ('OPEN','EXPIRED','CLOSED') | INDEX idx_saved_conn_expiry (status, expires_at) | — | — |
| `expires_at` | TIMESTAMPTZ | NOT NULL; created_at + 7 ngày; Worker đóng khi hết hạn | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `closed_at` | TIMESTAMPTZ | NULL | — | — | — |

### `saved_connection_messages`

Tin nhắn trong kênh kết nối 7 ngày, giữ bí danh của phòng (N04, QT12). Dịch vụ kiểm participant thuộc phòng nguồn của connection và đúng bên được phép trao đổi; kiểm người gọi, trạng thái và expires_at mỗi lần gửi. Purge theo purge_after của từng tin, không theo ngày tạo phòng (D15).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `connection_id` | UUID | NOT NULL | INDEX idx_saved_conn_msg_time (connection_id, created_at) | saved_connections.id | CASCADE |
| `participant_id` | UUID | NOT NULL | — | drop_participants.id | RESTRICT |
| `body` | TEXT | NOT NULL; CHECK (char_length(body) <= 1000) | — | — | — |
| `is_hidden` | BOOLEAN | NOT NULL; DEFAULT FALSE | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | INDEX idx_saved_conn_messages_created_stats (created_at) | — | — |
| `purge_after` | TIMESTAMPTZ | NOT NULL; created_at + 90 ngày (QT12); Worker dọn theo purge_after, bỏ qua tin nhắn có moderation_reports.status IN ('OPEN','AUTO_HIDDEN'); không xóa metadata drop_rooms (D15) | INDEX idx_saved_conn_msg_purge (purge_after) | — | — |

### `saved_connection_reads`

Mốc đã đọc của một bên trong kênh kết nối 7 ngày (N04, T-367). Tin của bên kia, chưa ẩn, có (created_at, id) lớn hơn mốc là chưa đọc; mốc chỉ tiến (API-176).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `connection_id` | UUID | NOT NULL; PK (connection_id, user_id) | PK | saved_connections.id | CASCADE |
| `user_id` | UUID | NOT NULL | idx_saved_conn_reads_user | users.id | RESTRICT |
| `last_read_at` | TIMESTAMPTZ | NOT NULL | — | — | — |
| `last_read_message_id` | UUID | NOT NULL; không FK vì tin bị dọn theo purge_after | — | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `takeaway_cards`

Thẻ tổng kết sau phiên: đề bài, nhận định của người dùng, ý đã ghim; mặc định riêng tư (N04, QT11). Giữ hành vi SET NULL và quyền riêng tư hiện có; không sao chép thêm danh tính/nội dung chưa được phép để né chính sách purge. D15 giữ metadata phòng để truy vết kết quả và kiểm toán.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `user_id` | UUID | NOT NULL; UNIQUE (user_id, room_id) | UNIQUE (user_id, room_id); INDEX idx_takeaway_user (user_id, created_at) | users.id | RESTRICT |
| `room_id` | UUID | NULL | — | drop_rooms.id | SET NULL — thẻ giữ lại sau khi xóa phòng hết hạn |
| `prompt` | TEXT | NOT NULL | — | — | — |
| `own_statement` | TEXT | NOT NULL | — | — | — |
| `pinned_points` | JSONB | NOT NULL; DEFAULT '[]'; nội dung của người không lộ diện đã ẩn danh hóa | — | — | — |
| `is_public` | BOOLEAN | NOT NULL; DEFAULT FALSE | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `pbl_projects`

Đồ án học phần theo dự án trên Hồ sơ năng lực (U03). API-09/API-10 lưu semester và summary; giữ year và is_public hiện có, không suy diễn semester = year.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `user_id` | UUID | NOT NULL | INDEX idx_pbl_user (user_id) | users.id | RESTRICT |
| `title` | VARCHAR(255) | NOT NULL | — | — | — |
| `course_name` | VARCHAR(150) | NULL | — | — | — |
| `year` | SMALLINT | NULL; CHECK (year BETWEEN 2000 AND 2100) | — | — | — |
| `link_url` | TEXT | NULL | — | — | — |
| `source` | VARCHAR(12) | NOT NULL; DEFAULT 'MANUAL'; CHECK IN ('MANUAL','SUGGESTED') | — | — | — |
| `competition_id` | UUID | NULL; gợi ý từ lịch sử dự thi | — | competitions.id | SET NULL |
| `is_public` | BOOLEAN | NOT NULL; DEFAULT FALSE | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `semester` | VARCHAR(20) | NULL; học kỳ từ API-09/API-10, không đồng nhất với year | — | — | — |
| `summary` | VARCHAR(500) | NULL; tóm tắt từ API-09/API-10 | — | — | — |

### `feed_posts`

Bài đăng ý tưởng tối đa 300 ký tự, gắn thẻ cuộc thi (N05, G04).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `author_id` | UUID | NOT NULL | INDEX idx_feed_posts_author (author_id) | users.id | RESTRICT |
| `competition_id` | UUID | NULL | INDEX idx_feed_posts_comp_time (competition_id, created_at DESC) WHERE status = 'VISIBLE' | competitions.id | SET NULL |
| `body` | TEXT | NOT NULL; CHECK (char_length(body) <= 300); trích đoạn cho khách cắt tại API | — | — | — |
| `status` | VARCHAR(12) | NOT NULL; DEFAULT 'VISIBLE'; CHECK IN ('VISIBLE','AUTO_HIDDEN','REMOVED') | — | — | — |
| `source` | VARCHAR(16) | NOT NULL; DEFAULT 'DIRECT'; CHECK IN ('DIRECT','ELIMINATED_TEAM'); đội dừng bước tự chọn đăng (QT10) | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | INDEX idx_feed_posts_time (created_at DESC) WHERE status = 'VISIBLE' | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `feed_aliases`

Bí danh cố định theo cặp (người dùng, bài đăng); không liên kết được giữa các bài (QT5).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `post_id` | UUID | NOT NULL; PK (post_id, user_id); UNIQUE (post_id, alias) | PK; UNIQUE (post_id, alias) | feed_posts.id | CASCADE |
| `user_id` | UUID | NOT NULL | — | users.id | RESTRICT |
| `alias` | VARCHAR(40) | NOT NULL | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `feed_comments`

Bình luận bắt buộc một trong 4 nhãn định hướng phản biện (N05).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `post_id` | UUID | NOT NULL | INDEX idx_feed_comments_post_time (post_id, created_at) | feed_posts.id | CASCADE |
| `author_id` | UUID | NOT NULL; hiển thị qua feed_aliases | INDEX idx_feed_comments_author (author_id) | users.id | RESTRICT |
| `direction_tag` | VARCHAR(20) | NOT NULL; CHECK IN ('TECH_CONTRIBUTION','BUSINESS_CRITIQUE','RISK','JOIN_TEAM') | — | — | — |
| `body` | TEXT | NOT NULL; CHECK (char_length(body) <= 500); đã lọc số điện thoại, liên kết cá nhân | — | — | — |
| `status` | VARCHAR(12) | NOT NULL; DEFAULT 'VISIBLE'; CHECK IN ('VISIBLE','AUTO_HIDDEN','REMOVED') | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `feed_reactions`

4 nhãn đánh giá nhanh chuyên môn trên bài đăng (N05).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `post_id` | UUID | NOT NULL; PK (post_id, user_id, kind) | PK | feed_posts.id | CASCADE |
| `user_id` | UUID | NOT NULL | — | users.id | RESTRICT |
| `kind` | VARCHAR(12) | NOT NULL; CHECK IN ('CREATIVE','FEASIBLE','IMPACTFUL','NEEDS_WORK'); nhãn hiển thị cấu hình ở UI | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `feed_post_hides`

Bài một sinh viên đã ẩn khỏi Bảng tin của riêng mình (N05, T-366). Chỉ lọc API-20 theo người xem, không đổi trạng thái bài và không ảnh hưởng người khác; bỏ ẩn thì xóa dòng.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `user_id` | UUID | NOT NULL; PK (user_id, post_id) | PK | users.id | RESTRICT |
| `post_id` | UUID | NOT NULL | idx_feed_post_hides_post | feed_posts.id | CASCADE |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `feed_connections`

Yêu cầu kết nối hai chiều giữa chủ bài và người bình luận, kênh 72 giờ và lựa chọn xem danh tính (QT6, N06, N07). Dịch vụ suy ra post_id/commenter_id từ comment_id và poster_id từ feed_posts; kiểm requester là một trong hai bên. Chấp nhận, gửi tin và lộ diện kiểm người gọi thuộc kênh; lộ diện chỉ khi cả hai đồng ý. Predicate bảo vệ REQUESTED/OPEN/REVEALED; khi mở kênh khóa dòng bài đăng và kiểm giới hạn 5 kênh trong cùng transaction, chỉ đếm status IN ('OPEN','REVEALED') AND expires_at > now().

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `post_id` | UUID | NOT NULL; UNIQUE (post_id, commenter_id) WHERE status IN ('REQUESTED','OPEN','REVEALED'); khi mở kênh khóa dòng feed_posts và kiểm tối đa 5 kênh có status IN ('OPEN','REVEALED') AND expires_at > now() trong cùng transaction | UNIQUE ux_feed_conn_pair_active (post_id, commenter_id) WHERE status IN ('REQUESTED','OPEN','REVEALED'); INDEX idx_feed_conn_post (post_id, status) | feed_posts.id | RESTRICT |
| `comment_id` | UUID | NOT NULL; bình luận làm điểm khởi đầu | — | feed_comments.id | RESTRICT |
| `poster_id` | UUID | NOT NULL | — | users.id | RESTRICT |
| `commenter_id` | UUID | NOT NULL; CHECK (commenter_id <> poster_id) | INDEX idx_feed_conn_commenter (commenter_id, status) | users.id | RESTRICT |
| `requester_id` | UUID | NOT NULL; CHECK (requester_id IN (poster_id, commenter_id)) | — | users.id | RESTRICT |
| `status` | VARCHAR(16) | NOT NULL; DEFAULT 'REQUESTED'; CHECK IN ('REQUESTED','REQUEST_EXPIRED','OPEN','EXPIRED','CLOSED','REVEALED') | — | — | — |
| `request_expires_at` | TIMESTAMPTZ | NOT NULL; created_at + 72 giờ; hết hạn không báo từ chối | INDEX idx_feed_conn_request_expiry (status, request_expires_at) | — | — |
| `opened_at` | TIMESTAMPTZ | NULL | — | — | — |
| `expires_at` | TIMESTAMPTZ | NULL; opened_at + 72 giờ | INDEX idx_feed_conn_expiry (status, expires_at) | — | — |
| `reveal_deadline` | TIMESTAMPTZ | NULL; CHECK (reveal_deadline = expires_at + interval '24 hours') | — | — | — |
| `reveal_by_poster` | BOOLEAN | NOT NULL; DEFAULT FALSE; hủy được khi bên kia chưa chọn | — | — | — |
| `reveal_by_commenter` | BOOLEAN | NOT NULL; DEFAULT FALSE | — | — | — |
| `revealed_at` | TIMESTAMPTZ | NULL; đặt khi cả hai cờ TRUE | — | — | — |
| `closed_by_id` | UUID | NULL; bên rời kênh | — | users.id | SET NULL |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `feed_connection_messages`

Tin nhắn trong kênh trao đổi Bảng tin, xóa sau 90 ngày (N06, QT12). Dịch vụ kiểm sender_id là poster_id hoặc commenter_id của connection, lấy từ phiên đăng nhập; kiểm kênh còn quyền gửi và chưa hết hạn, kể cả trạng thái đã REVEALED. Người ngoài không được gửi/đọc hoặc chọn lộ diện. Purge theo từng tin và D15.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `connection_id` | UUID | NOT NULL | INDEX idx_feed_conn_msg_time (connection_id, created_at) | feed_connections.id | CASCADE |
| `sender_id` | UUID | NOT NULL; hiển thị qua bí danh của bài đăng | — | users.id | RESTRICT |
| `body` | TEXT | NOT NULL; CHECK (char_length(body) <= 1000) | — | — | — |
| `is_hidden` | BOOLEAN | NOT NULL; DEFAULT FALSE | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `purge_after` | TIMESTAMPTZ | NOT NULL; created_at + 90 ngày (QT12); Worker dọn theo purge_after, bỏ qua tin nhắn có moderation_reports.status IN ('OPEN','AUTO_HIDDEN'); không xóa metadata drop_rooms (D15) | INDEX idx_feed_conn_msg_purge (purge_after) | — | — |

### `feed_connection_reads`

Mốc đã đọc của một bên trong kênh trao đổi 72 giờ từ Bảng tin (N06, T-367), cùng quy tắc saved_connection_reads (API-175).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `connection_id` | UUID | NOT NULL; PK (connection_id, user_id) | PK | feed_connections.id | CASCADE |
| `user_id` | UUID | NOT NULL | idx_feed_conn_reads_user | users.id | RESTRICT |
| `last_read_at` | TIMESTAMPTZ | NOT NULL | — | — | — |
| `last_read_message_id` | UUID | NOT NULL; không FK vì tin bị dọn theo purge_after | — | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `moderation_reports`

Báo cáo vi phạm kèm bản chụp bằng chứng; mỗi tài khoản một báo cáo mỗi nội dung (QT11, U11, A03). Không dọn tin nhắn có báo cáo OPEN/AUTO_HIDDEN. Chỉ giữ PII cần thiết trong evidence_snapshot và giới hạn quyền đọc. Khi kết thúc, ghi resolved_at; Worker ẩn danh hóa hoặc xóa nội dung evidence_snapshot chậm nhất resolved_at + 180 ngày cho RESOLVED_VIOLATION/RESOLVED_DISMISSED (tương ứng đã xử lý/bác bỏ), không thêm trạng thái RESOLVED hoặc DISMISSED mới. Giữ metadata báo cáo và metadata drop_rooms; không dựa vào CASCADE từ cha để bảo toàn bằng chứng đa hình.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `reporter_id` | UUID | NOT NULL; UNIQUE (reporter_id, target_type, target_id); chỉ tài khoản đã xác minh được tính ngưỡng | UNIQUE (reporter_id, target_type, target_id) | users.id | RESTRICT |
| `target_type` | VARCHAR(30) | NOT NULL; CHECK IN ('FEED_POST','FEED_COMMENT','DROP_MESSAGE','SAVED_CONNECTION_MESSAGE','FEED_CONNECTION_MESSAGE') | INDEX idx_reports_target (target_type, target_id) | — | — |
| `target_id` | UUID | NOT NULL; khóa đa hình, kiểm tồn tại ở dịch vụ | — | — | — |
| `target_user_id` | UUID | NOT NULL; không trả về cho người báo cáo | INDEX idx_reports_target_user (target_user_id) | users.id | RESTRICT |
| `reason_code` | VARCHAR(20) | NOT NULL; CHECK IN ('SPAM','HARASSMENT','PERSONAL_INFO','IDEA_THEFT','INAPPROPRIATE','OTHER') | — | — | — |
| `detail` | TEXT | NULL | — | — | — |
| `evidence_snapshot` | JSONB | NOT NULL; bản chụp lúc báo cáo; giữ khi OPEN/AUTO_HIDDEN; chậm nhất 180 ngày sau resolved_at của RESOLVED_VIOLATION/RESOLVED_DISMISSED phải ẩn danh hóa hoặc xóa nội dung (ghi JSONB '{}' khi xóa nội dung, giữ NOT NULL và metadata báo cáo) | — | — | — |
| `status` | VARCHAR(20) | NOT NULL; DEFAULT 'OPEN'; CHECK IN ('OPEN','AUTO_HIDDEN','RESOLVED_VIOLATION','RESOLVED_DISMISSED'); CHECK (status NOT IN ('RESOLVED_VIOLATION','RESOLVED_DISMISSED') OR resolved_at IS NOT NULL) | INDEX idx_reports_status (status, created_at) | — | — |
| `resolved_by_id` | UUID | NULL | — | users.id | SET NULL |
| `resolved_at` | TIMESTAMPTZ | NULL khi chưa kết thúc; bắt buộc có giá trị ở RESOLVED_VIOLATION/RESOLVED_DISMISSED theo CHECK tại status; mốc bắt đầu hạn 180 ngày dọn evidence_snapshot | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `sanctions`

Chế tài phân bậc: Cảnh cáo → Hạn chế ẩn danh 7 ngày → Khóa tài khoản (QT11, A03).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `user_id` | UUID | NOT NULL | INDEX idx_sanctions_user (user_id, starts_at) | users.id | RESTRICT |
| `report_id` | UUID | NULL | — | moderation_reports.id | RESTRICT |
| `level` | VARCHAR(16) | NOT NULL; CHECK IN ('WARNING','ANON_RESTRICT_7D','ACCOUNT_LOCK'); khóa tài khoản thu hồi mọi auth_sessions | — | — | — |
| `reason` | TEXT | NOT NULL | — | — | — |
| `starts_at` | TIMESTAMPTZ | NOT NULL | — | — | — |
| `ends_at` | TIMESTAMPTZ | NULL; = starts_at + 7 ngày với ANON_RESTRICT_7D; NULL với ACCOUNT_LOCK | — | — | — |
| `issued_by_id` | UUID | NOT NULL | — | users.id | RESTRICT |
| `revoked_at` | TIMESTAMPTZ | NULL; khi khiếu nại được chấp nhận | — | — | — |

### `appeals`

Khiếu nại một lần cho mỗi quyết định chế tài (U11, A03, QT11).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `sanction_id` | UUID | NOT NULL; UNIQUE — một khiếu nại mỗi quyết định | UNIQUE | sanctions.id | RESTRICT |
| `user_id` | UUID | NOT NULL | INDEX idx_appeals_user (user_id) | users.id | RESTRICT |
| `statement` | TEXT | NOT NULL; CHECK (char_length(statement) <= 2000) | — | — | — |
| `status` | VARCHAR(10) | NOT NULL; DEFAULT 'PENDING'; CHECK IN ('PENDING','ACCEPTED','REJECTED') | INDEX idx_appeals_status (status, created_at) | — | — |
| `decided_by_id` | UUID | NULL | — | users.id | SET NULL |
| `decision_note` | TEXT | NULL; CHECK (status = 'PENDING' OR decision_note IS NOT NULL) | — | — | — |
| `decided_at` | TIMESTAMPTZ | NULL | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `alias_blocks`

Danh sách chặn theo bí danh; ẩn toàn bộ tương tác của người bị chặn với người chặn (U11). id UUIDv7 là blockId trả tại API-150 và dùng ở API-70 DELETE; dịch vụ kiểm người gọi là blocker_id. Giữ UNIQUE ux_alias_blocks_pair (blocker_id, blocked_user_id); không trả blocked_user_id hoặc danh tính phía sau bí danh.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7; API-150 trả dưới tên blockId, API-70 DELETE dùng chính ID này | PK | — | — |
| `blocker_id` | UUID | NOT NULL; UNIQUE (blocker_id, blocked_user_id) | UNIQUE ux_alias_blocks_pair (blocker_id, blocked_user_id) | users.id | RESTRICT |
| `blocked_user_id` | UUID | NOT NULL; không bao giờ trả về API | INDEX idx_alias_blocks_blocked (blocked_user_id) | users.id | RESTRICT |
| `context_type` | VARCHAR(20) | NOT NULL; CHECK IN ('FEED_POST','DROP_ROOM','FEED_CONNECTION','SAVED_CONNECTION') | — | — | — |
| `context_id` | UUID | NOT NULL | — | — | — |
| `alias` | VARCHAR(40) | NOT NULL; bí danh hiển thị lúc chặn | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `audit_logs`

Nhật ký kiểm toán chỉ ghi thêm: quyền INSERT/SELECT, trigger chặn UPDATE/DELETE, chuỗi băm phát hiện sửa (A04, QT7, QT9, QT11). Payload before_data/after_data chỉ giữ ID và trạng thái cần thiết cho kiểm toán; loại token, OTP và toàn văn dữ liệu cá nhân dư thừa trước khi ghi. Lý do và metadata kiểm toán bắt buộc được tối thiểu hóa, không dùng làm nơi chứa PII hoặc bí mật. Không ghi IP thô vào ip_address theo Q5; giữ cột nullable để không thay đổi schema ngoài phạm vi. Không sửa/xóa nhật ký bất biến hay phá chuỗi băm để ẩn danh hóa.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | BIGSERIAL | PRIMARY KEY; số thứ tự tăng nghiêm ngặt cho chuỗi băm prev_hash → row_hash (nội bộ, không lộ ra URL) | PK | — | — |
| `actor_id` | UUID | NULL; NULL = hệ thống/Worker | INDEX idx_audit_actor_time (actor_id, created_at) | users.id | RESTRICT |
| `actor_role` | VARCHAR(20) | NULL | — | — | — |
| `action` | VARCHAR(40) | NOT NULL; ví dụ UNIT_APPROVED, DEADLINE_EXTENDED, SCORE_UNLOCKED, RESULTS_PUBLISHED, SANCTION_ISSUED, IDENTITY_VIEWED, STUDENT_VERIFIED, JUDGE_REMOVED, MENTOR_REMOVED | INDEX idx_audit_action_time (action, created_at) | — | — |
| `target_type` | VARCHAR(30) | NULL | INDEX idx_audit_comp_publish_stats (target_type, target_id, action, created_at) | — | — |
| `target_id` | UUID | NULL | — | — | — |
| `reason` | TEXT | NULL; CHECK (action <> 'IDENTITY_VIEWED' OR reason IS NOT NULL) | — | — | — |
| `before_data` | JSONB | NULL; nếu có chỉ giữ ID và trạng thái cần thiết; loại token, OTP và toàn văn PII dư thừa trước khi ghi (Q5) | — | — | — |
| `after_data` | JSONB | NULL; nếu có chỉ giữ ID và trạng thái cần thiết; loại token, OTP và toàn văn PII dư thừa trước khi ghi (Q5) | — | — | — |
| `ip_address` | INET | NULL; không ghi IP thô theo nguyên tắc tối thiểu hóa Q5 | — | — | — |
| `correlation_id` | UUID | NULL | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `prev_hash` | CHAR(64) | NOT NULL; row_hash của bản ghi trước | — | — | — |
| `row_hash` | CHAR(64) | NOT NULL; UNIQUE; SHA-256(prev_hash \|\| nội dung bản ghi) | UNIQUE | — | — |

### `notifications`

Thông báo trong ứng dụng và lịch sử gửi qua kênh khác; sinh từ outbox (U12, N12).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `user_id` | UUID | NOT NULL | INDEX idx_notifications_unread (user_id, created_at DESC) WHERE read_at IS NULL | users.id | CASCADE — dữ liệu tạm của tài khoản |
| `outbox_event_id` | UUID | NULL; UNIQUE (outbox_event_id, user_id, channel) chống gửi trùng | UNIQUE (outbox_event_id, user_id, channel) | outbox_events.id | SET NULL |
| `event_type` | VARCHAR(40) | NOT NULL | — | — | — |
| `channel` | VARCHAR(10) | NOT NULL; CHECK IN ('IN_APP','EMAIL','WEB_PUSH','ZALO') | — | — | — |
| `title` | VARCHAR(150) | NOT NULL | — | — | — |
| `body` | TEXT | NULL | — | — | — |
| `link_path` | VARCHAR(255) | NULL; đường dẫn nội bộ | — | — | — |
| `read_at` | TIMESTAMPTZ | NULL | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `notification_preferences`

Tùy chọn kênh nhận theo nhóm sự kiện của người dùng (U12, N12). Endpoint và khóa Web Push của API-76 được lưu riêng trong push_subscriptions theo người dùng/thiết bị (DB-1).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `user_id` | UUID | NOT NULL; PK (user_id, event_group, channel) | PK | users.id | CASCADE |
| `event_group` | VARCHAR(20) | NOT NULL; CHECK IN ('DROP_REMINDER','REVEAL_ACCEPTED','DEADLINE','RESULTS','ROLE_EVENTS') | — | — | — |
| `channel` | VARCHAR(10) | NOT NULL; CHECK IN ('IN_APP','EMAIL','WEB_PUSH','ZALO') | — | — | — |
| `enabled` | BOOLEAN | NOT NULL; DEFAULT TRUE | — | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `push_subscriptions`

Subscription Web Push theo người dùng/thiết bị cho API-76 (N12). Ánh xạ keys.p256dh vào p256dh và keys.auth vào auth_secret; endpoint duy nhất. Chỉ chủ subscription được đăng ký/hủy; không ghi endpoint hoặc khóa bí mật vào audit payload. Không thay thế notification_preferences. Khi ẩn danh hóa tài khoản (QT12), Worker xóa hẳn các dòng của người đó; tệp xuất dữ liệu (API-14) không kèm bảng này vì là khóa bí mật của trình duyệt.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 | PK | — | — |
| `user_id` | UUID | NOT NULL | INDEX idx_push_subscriptions_user (user_id) | users.id | CASCADE |
| `endpoint` | TEXT | NOT NULL; UNIQUE | UNIQUE ux_push_subscriptions_endpoint (endpoint) | — | — |
| `p256dh` | TEXT | NOT NULL | — | — | — |
| `auth_secret` | TEXT | NOT NULL | — | — | — |
| `user_agent` | VARCHAR(255) | NULL | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `outbox_events`

Sự kiện Outbox ghi cùng giao dịch nghiệp vụ, Worker xử lý có thử lại và chống chạy trùng (QT10, U12, N10).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `aggregate_type` | VARCHAR(30) | NOT NULL; ví dụ COMPETITION, ROUND, TEAM | — | — | — |
| `aggregate_id` | UUID | NOT NULL | — | — | — |
| `event_type` | VARCHAR(40) | NOT NULL; ví dụ RESULTS_PUBLISHED, CERTIFICATE_RENDER, NOTIFY, FILE_DELETE, DATA_EXPORT | — | — | — |
| `payload` | JSONB | NOT NULL | — | — | — |
| `idempotency_key` | VARCHAR(100) | NOT NULL; UNIQUE | UNIQUE | — | — |
| `status` | VARCHAR(12) | NOT NULL; DEFAULT 'PENDING'; CHECK IN ('PENDING','PROCESSING','DONE','FAILED') | INDEX idx_outbox_poll (status, available_at) WHERE status IN ('PENDING','PROCESSING') | — | — |
| `attempts` | SMALLINT | NOT NULL; DEFAULT 0; CHECK (attempts BETWEEN 0 AND 10) | — | — | — |
| `available_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now(); lùi dần khi thử lại | — | — | — |
| `locked_by` | VARCHAR(64) | NULL; mã tiến trình Worker | — | — | — |
| `locked_at` | TIMESTAMPTZ | NULL; Worker quét thu hồi bản ghi PROCESSING quá 5 phút về lại PENDING khi tiến trình bị ngắt đột ngột | — | — | — |
| `processed_at` | TIMESTAMPTZ | NULL | — | — | — |
| `last_error` | TEXT | NULL | — | — | — |
| `correlation_id` | VARCHAR(128) | NULL; mã tương quan của request ghi sự kiện, Worker ghi lại trong log (T-082) | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `research_projects`

Hồ sơ, thuyết minh và trạng thái xét duyệt. Giữ trạng thái ACTIVE, CLOSED và kết luận PASS/FAIL đã thống nhất với ADR-16, Tab 1 và API. Các index lead/status, advisor/status, unit/status phục vụ danh sách theo quyền API-144.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY · UUIDv7 | PK | — | — |
| `lead_id` | UUID | NOT NULL | INDEX idx_research_projects_lead_status (lead_id, status) | users.id | RESTRICT |
| `advisor_id` | UUID | NULL khi DRAFT; CHECK bắt buộc có giá trị khi status khác DRAFT | INDEX idx_research_projects_advisor_status (advisor_id, status) | users.id | RESTRICT |
| `unit_id` | UUID | NULL khi DRAFT; CHECK bắt buộc có giá trị khi status khác DRAFT | — | organizer_units.id | RESTRICT |
| `title` | TEXT | NOT NULL | — | — | — |
| `summary` | TEXT | NOT NULL | — | — | — |
| `question` | TEXT | NULL khi DRAFT; CHECK bắt buộc có giá trị khi status khác DRAFT | — | — | — |
| `objective` | TEXT | NULL khi DRAFT; CHECK bắt buộc có giá trị khi status khác DRAFT | — | — | — |
| `method` | TEXT | NULL khi DRAFT; CHECK bắt buộc có giá trị khi status khác DRAFT | — | — | — |
| `status` | VARCHAR(24) | NOT NULL DEFAULT 'DRAFT'; CHECK IN (DRAFT, AWAITING_ADVISOR, AWAITING_UNIT, ACTIVE, AWAITING_ACCEPTANCE, CLOSED) | INDEX idx_research_projects_unit_status (unit_id, status) | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `research_members`

Lời mời theo đề tài và tư cách thành viên sau xác nhận. UNIQUE cặp hỗ trợ danh sách thành viên theo project_id; index user/status phục vụ API-149 lọc lời mời của người nhận. Ký hiệu FK không hàm ý PostgreSQL tự tạo index phía tham chiếu.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY · UUIDv7 | PK | — | — |
| `project_id` | UUID | NOT NULL | — | research_projects.id | RESTRICT |
| `user_id` | UUID | NOT NULL | INDEX idx_research_members_user_status (user_id, status) | users.id | RESTRICT |
| `status` | VARCHAR(12) | NOT NULL DEFAULT 'PENDING'; CHECK IN (PENDING, ACCEPTED, DECLINED, EXPIRED); EXPIRED khi đề tài được gửi lúc lời mời còn PENDING; mời lại cập nhật dòng DECLINED/EXPIRED về PENDING | UNIQUE ux_research_members_pair (project_id, user_id) | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now(); mốc tính thời gian chờ mời lại | — | — | — |

### `research_decisions`

Lịch sử phản hồi khi xét duyệt thuyết minh, gồm các lần gửi lại. Index project/time phục vụ lịch sử xét duyệt của hồ sơ tại API-145; không tạo index riêng actor_id khi chưa có truy vấn cần dùng.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY · UUIDv7 | PK | — | — |
| `project_id` | UUID | NOT NULL | INDEX idx_research_decisions_project_time (project_id, created_at) | research_projects.id | RESTRICT |
| `actor_id` | UUID | NOT NULL | — | users.id | RESTRICT |
| `stage` | VARCHAR(12) | NOT NULL; CHECK IN (ADVISOR, UNIT) | — | — | — |
| `approved` | BOOLEAN | NOT NULL | — | — | — |
| `reason` | TEXT | CHECK approved OR NULLIF(trim(reason), '') IS NOT NULL | — | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now(); dấu thời gian bắt buộc của sự kiện đã ghi nhận | — | — | — |

### `research_reports`

Tệp báo cáo cuối kỳ lưu trong vùng riêng của đề tài. UNIQUE project_id phục vụ đọc báo cáo của hồ sơ; không tạo index riêng submitted_by khi chưa có truy vấn cần dùng.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY · UUIDv7 | PK | — | — |
| `project_id` | UUID | NOT NULL UNIQUE | UNIQUE ux_research_reports_project (project_id) | research_projects.id | RESTRICT |
| `object_key` | TEXT | NOT NULL UNIQUE | UNIQUE ux_research_reports_object (object_key) | — | — |
| `submitted_by` | UUID | NOT NULL | — | users.id | RESTRICT |
| `submitted_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now(); dấu thời gian bắt buộc của sự kiện đã ghi nhận | — | — | — |
| `note` | VARCHAR(500) | NULL; ghi chú báo cáo tổng kết tại SC-46 | — | — | — |

### `research_acceptances`

Kết luận nghiệm thu của đơn vị chủ trì. UNIQUE report_id phục vụ đọc kết luận theo báo cáo; không tạo index riêng actor_id khi chưa có truy vấn cần dùng.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY · UUIDv7 | PK | — | — |
| `report_id` | UUID | NOT NULL UNIQUE | UNIQUE ux_research_acceptances_report (report_id) | research_reports.id | RESTRICT |
| `actor_id` | UUID | NOT NULL | — | users.id | RESTRICT |
| `outcome` | VARCHAR(4) | NOT NULL; CHECK IN (PASS, FAIL) | — | — | — |
| `comment` | TEXT | NOT NULL; CHECK trim(comment) <> '' | — | — | — |
| `decided_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now(); dấu thời gian bắt buộc của sự kiện đã ghi nhận | — | — | — |

### `research_competition_links`

Quan hệ có hướng giữa đề tài và hồ sơ đội thi; chỉ hiển thị liên kết sau kiểm quyền. Hai partial unique chống trùng theo hướng QT17; index project_id/team_id phục vụ đọc liên kết cả hai hướng sau kiểm quyền tại API-145/API-22, không phụ thuộc predicate direction.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY · UUIDv7 | PK | — | — |
| `project_id` | UUID | NOT NULL | INDEX idx_research_links_project (project_id) | research_projects.id | RESTRICT |
| `team_id` | UUID | NOT NULL; FK (team_id, competition_id) → teams(id, competition_id) MATCH SIMPLE ON DELETE RESTRICT; thay FK đơn team_id; ô Khóa ngoại chỉ dẫn đích, không tạo thêm FK đơn tại dòng này | INDEX idx_research_links_team (team_id) | teams.id | RESTRICT — áp dụng cho FK ghép tại dòng này |
| `competition_id` | UUID | NOT NULL | INDEX idx_research_links_competition (competition_id) | competitions.id | RESTRICT |
| `direction` | VARCHAR(20) | NOT NULL; CHECK IN (TO_COMPETITION, TO_RESEARCH) | UNIQUE ux_research_links_to_competition (project_id, competition_id) WHERE direction = 'TO_COMPETITION'; UNIQUE ux_research_links_to_research (team_id) WHERE direction = 'TO_RESEARCH' | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `research_topics`

Đề tài gợi ý do giảng viên đăng để sinh viên ứng tuyển (ADR-58). Không phải hồ sơ NCKH: chỉ khi giảng viên nhận một sinh viên mới có dòng research_projects. Mỗi đề tài nhận tối đa một người và không mở lại sau khi đóng.

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `advisor_id` | UUID | NOT NULL; người đăng, tài khoản STAFF | INDEX idx_research_topics_advisor (advisor_id, created_at) | users.id | RESTRICT |
| `title` | VARCHAR(255) | NOT NULL | — | — | — |
| `summary` | TEXT | NOT NULL | — | — | — |
| `status` | VARCHAR(10) | NOT NULL; DEFAULT 'OPEN'; CHECK IN ('OPEN','CLOSED') | INDEX idx_research_topics_status (status, created_at) | — | — |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

### `research_topic_applications`

Đơn ứng tuyển đề tài gợi ý (ADR-58). CHECK: PENDING khi và chỉ khi decided_at NULL; ACCEPTED khi và chỉ khi có project_id. Xóa tài khoản thì message về NULL (QT12).

| Cột | Kiểu | Ràng buộc | Chỉ mục | Khóa ngoại | Khi xóa |
|---|---|---|---|---|---|
| `id` | UUID | PRIMARY KEY; UUIDv7 (tăng theo thời gian, không lộ số lượng trên URL) | PK | — | — |
| `topic_id` | UUID | NOT NULL; một đơn chưa rút cho mỗi sinh viên; tối đa một đơn ACCEPTED | UNIQUE ux_research_topic_applications_active (topic_id, applicant_id) WHERE status <> 'WITHDRAWN'; UNIQUE ux_research_topic_applications_accepted (topic_id) WHERE status = 'ACCEPTED' | research_topics.id | RESTRICT |
| `applicant_id` | UUID | NOT NULL; tài khoản STUDENT có định danh trường | INDEX idx_research_topic_applications_applicant (applicant_id, created_at) | users.id | RESTRICT |
| `message` | VARCHAR(1000) | NULL; bắt buộc khi gửi đơn, NULL sau khi xóa tài khoản | — | — | — |
| `status` | VARCHAR(12) | NOT NULL; DEFAULT 'PENDING'; CHECK IN ('PENDING','ACCEPTED','DECLINED','WITHDRAWN') | — | — | — |
| `decision_reason` | VARCHAR(500) | NULL; lời nhắn của giảng viên hoặc lý do hệ thống từ chối khi đề tài đóng | — | — | — |
| `decided_at` | TIMESTAMPTZ | NULL; khác NULL khi đã trả lời hoặc đã rút (CHECK) | — | — | — |
| `project_id` | UUID | NULL; bản nháp đề tài tạo khi được nhận (CHECK) | UNIQUE ux_research_topic_applications_project (project_id) | research_projects.id | RESTRICT |
| `created_at` | TIMESTAMPTZ | NOT NULL; DEFAULT now() | — | — | — |

## 3.2. Quyết định thiết kế

| STT | Vấn đề | Đã chọn | Đã bỏ | Lý do |
|---|---|---|---|---|
| D01 | Cơ chế phiên đăng nhập (U01, QT1) | Bảng auth_sessions lưu token_hash, thời hạn theo vai trò (30 phút không hoạt động, tối đa 12 giờ với Admin/BTC/Giám khảo; 7 ngày trượt với Sinh viên); cookie HTTP-only + CSRF | JWT không trạng thái + refresh token | Thu hồi tức thời khi đăng xuất hoặc khóa tài khoản (QT1, QT11); không cần danh sách chặn token. |
| D02 | Khóa chỉnh sửa theo trường (QT7) | Khóa lưu ở Redis (khóa lock:{submissionId}:{fieldKey}, TTL 60 giây, gia hạn bằng tín hiệu duy trì); PostgreSQL chỉ giữ submission_versions | Bảng field_locks trong PostgreSQL | Khóa ngắn hạn, ghi rất thường xuyên và tự hết hạn; Redis có TTL sẵn, không làm phình CSDL. |
| D03 | Thông báo, chứng nhận và tác vụ phụ khi công bố (QT10) | outbox_events ghi trong cùng giao dịch nghiệp vụ; Worker xử lý theo available_at, thử lại tối đa 10 lần, idempotency_key chống chạy trùng | Gửi email/kết xuất ảnh ngay trong giao dịch | Tác vụ ngoài CSDL không hoàn tác được; Outbox giữ công bố nguyên tử và vẫn bảo đảm thông báo được gửi. |
| D04 | Bí danh trên Bảng tin (QT5) | Bảng feed_aliases khóa (post_id, user_id), UNIQUE (post_id, alias) | Một bí danh toàn cục mỗi người; bí danh ngẫu nhiên mỗi bình luận | Luồng trao đổi trong một bài nhất quán nhưng không liên kết được danh tính giữa các bài. |
| D05 | Bằng chứng báo cáo vi phạm (QT11, QT12) | moderation_reports.evidence_snapshot JSONB chụp nội dung lúc báo cáo; giữ khi OPEN/AUTO_HIDDEN, ẩn danh hóa hoặc xóa nội dung snapshot chậm nhất resolved_at + 180 ngày sau RESOLVED_VIOLATION/RESOLVED_DISMISSED, giữ metadata báo cáo (Q5) | Chỉ tham chiếu khóa tới nội dung gốc | Nội dung gốc có thể bị tạm ẩn, sửa hoặc xóa sau 90 ngày; bằng chứng phải giữ tới khi vụ việc khép lại. |
| D06 | Bảo đảm nhật ký kiểm toán bất biến (A04) | audit_logs: vai trò ứng dụng chỉ INSERT/SELECT, trigger BEFORE UPDATE OR DELETE ném lỗi; mỗi dòng có prev_hash và row_hash được tính tuần tự trong transaction nhờ pg_advisory_xact_lock(hashtext('audit_logs_chain')) (hoặc trigger BEFORE INSERT tự khóa); trước khi ghi, chỉ giữ ID/trạng thái cần thiết trong payload, loại token/OTP và toàn văn PII dư thừa (Q5) | Bảng thường, tin vào quyền ứng dụng; đọc MAX(id) không khóa khi ghi song song | Phát hiện được sửa trực tiếp trên CSDL và không bị phân nhánh/vỡ chuỗi băm khi nhiều giao dịch ghi đồng thời. |
| D07 | Xóa tài khoản theo yêu cầu (QT12, U04) | Ẩn danh hóa: đặt email = 'deleted+' \|\| id \|\| '@anonymized.local', school_email = NULL, full_name = 'Người dùng đã xóa', provider_subject = 'deleted:' \|\| id, student_code = NULL, users.anonymized_at = now(), thu hồi toàn bộ auth_sessions; bài đăng, bình luận, tin nhắn, Thẻ tổng kết, nhận định đăng ký cá nhân và đồ án đổi thành '[Nội dung đã xóa theo yêu cầu]', trừ nội dung còn báo cáo OPEN/AUTO_HIDDEN (Worker thay nốt khi báo cáo kết luận); giữ ID và các FK; FK lịch sử tới users dùng RESTRICT, các FK dữ liệu tạm/metadata giữ hành vi riêng tại 3.1 | Xóa vật lý kèm CASCADE; gán NULL lên cột NOT NULL hoặc giữ nguyên provider_subject khiến không đăng ký lại được | Giữ toàn vẹn tham chiếu với đội, điểm, kết quả và nhật ký kiểm toán như QT12 yêu cầu, không vi phạm NOT NULL/UNIQUE và không khóa vĩnh viễn tài khoản Google/email trường nếu người dùng quay lại. Giảm thiểu PII trước khi ghi audit/snapshot; không sửa audit bất biến. Audit chỉ giữ ID/trạng thái cần thiết; bằng chứng xử lý theo hạn 180 ngày tại D05, tin nhắn theo D15. Tệp export giữ 7 ngày; URL tải tối đa 24 giờ và không quá export_expires_at. |
| D08 | Lưu tiêu chí và điểm (QT9) | Chuẩn hóa rubric_criteria + scores + score_items; CHECK 1–10; tie_break_priority duy nhất mỗi cuộc thi | Lưu toàn bộ điểm dạng JSONB trong scores | Ràng buộc thang điểm bằng CHECK, tính trung bình và phá hòa bằng SQL, RESTRICT không cho xóa tiêu chí đã có điểm. |
| D09 | Kiểu lưu trạng thái | VARCHAR + CHECK IN với giá trị VIẾT_HOA | Kiểu ENUM của PostgreSQL | Thêm giá trị chỉ cần migration đổi CHECK, không vướng giới hạn ALTER TYPE; Prisma ánh xạ tốt sang union type. |
| D10 | Mã mời đội (U05, U06) | teams.invite_code CHAR(6) Crockford Base32 + partial unique WHERE invite_code IS NOT NULL; Worker đặt NULL khi hết hạn/thu hồi; đường dẫn dùng token 128 bit lưu hash riêng | Bảng invite_codes riêng; nhúng mã 6 ký tự vào đường dẫn | Một mã hoạt động mỗi đội, không trùng giữa các đội, không lộ mã ngắn qua đường dẫn chia sẻ. |
| D11 | Lưu thời gian và hạn chót (QT7) | TIMESTAMPTZ lưu UTC, hiển thị và tính hạn theo Asia/Ho_Chi_Minh | TIMESTAMP không múi giờ theo giờ Việt Nam | Container và CI chạy UTC; tránh lệch 7 giờ khi so hạn nộp, hạn kênh 72 giờ, phiên 20:00. |
| D12 | Lựa chọn cuối phiên ghép đội (QT5) | drop_reveal_choices một dòng mỗi người quyết định; kết quả = lựa chọn thấp hơn (REVEAL > SAVE_CONNECTION > END) ghi vào drop_rooms.outcome trong giao dịch | Một cột trạng thái chung ở drop_rooms cập nhật theo lượt bấm | Không lộ lựa chọn của từng bên, tính kết quả một lần và tái lập được khi kiểm thử. |
| D13 | Kênh trao đổi trên Bảng tin (QT6) | Một bảng feed_connections gồm yêu cầu, kênh và hai cờ xem danh tính. Giữ ux_feed_conn_pair_active (post_id, commenter_id) WHERE status IN ('REQUESTED','OPEN','REVEALED'). Khi mở kênh khóa dòng feed_posts, kiểm trùng cặp và giới hạn 5 kênh trong cùng transaction; chỉ đếm status IN ('OPEN','REVEALED') AND expires_at > now(). Không dùng now() trong predicate index. | Tách bảng connection_requests và channels | Một vòng đời liên tục REQUESTED → OPEN → REVEALED/EXPIRED, truy vấn đơn giản, job hết hạn quét một chỉ mục. |
| D14 | Nội dung biểu mẫu nộp bài (U07, QT8) | Manifest nằm trong submission_versions.content JSONB: OFFICIAL/LINK_FIX lưu bất biến linksSnapshot[] và filesSnapshot[{fileId, objectKey, sha256, originalName}]. Giữ submission_links/submission_files phục vụ dữ liệu hiện tại, không thêm bảng snapshot. Khóa submissions, ghi phiên bản và cập nhật con trỏ trong cùng transaction; 0 chỉ biểu thị chưa có phiên bản. LINK_FIX chỉ sửa liên kết lỗi trong hạn QT8, giữ snapshot tệp và ghi audit. API-38 DELETE chỉ ghi removed_at khi tệp thuộc bất kỳ manifest OFFICIAL/LINK_FIX nào (T-117). | Thêm bảng snapshot/quan hệ tệp và URL theo phiên bản; dùng dữ liệu nháp hiện tại thay bản chính thức. | Q2 tại PR #170 chọn manifest để cố định bản chấm mà không thêm bảng. JSONB không có FK đến từng fileId: dịch vụ phải kiểm cấu trúc, phạm vi và tham chiếu khi tạo snapshot/xóa tệp, dùng cùng khóa submissions để tránh tranh chấp. Nháp hoặc LINK_FIX mới không sửa phiên bản cũ. |
| D15 | Hạn lưu trữ nhật ký trò chuyện 90 ngày (QT12) | Cột purge_after có chỉ mục trên 3 bảng tin nhắn (drop_messages, saved_connection_messages, feed_connection_messages); job xóa hằng đêm, bỏ qua tin nhắn đang có báo cáo mở (giữ metadata phòng drop_rooms để truy vết kết quả và kiểm toán) | Partition theo tháng | Đủ cho quy mô Thí điểm, ít phức tạp hơn khi migration và kiểm thử. |
| D16 | Định danh khóa chính và tham số trên URL (/teams/[teamId], /connections/[id]…) | 57 bảng: 50 bảng có PK đơn id UUID sinh UUIDv7, audit_logs có PK id BIGSERIAL, 6 bảng dùng PK ghép. alias_blocks dùng id UUIDv7 và giữ UNIQUE (blocker_id, blocked_user_id); push_subscriptions dùng id UUIDv7. FK/khóa đa hình dùng kiểu tương thích với đích. Đường dẫn mời dùng token ngẫu nhiên ≥ 128-bit lưu SHA-256; cơ chế sinh UUIDv7 triển khai và kiểm chứng tại task schema tương ứng. | id BIGSERIAL số tự tăng lộ ra URL; mã hóa AES hai chiều ở tầng API | UUIDv7 tránh ID tuần tự dễ liệt kê và có thành phần thời gian hỗ trợ sắp xếp/B-tree; không bảo đảm che giấu thứ tự hoặc thời điểm tạo. UUIDv7 không thay thế phân quyền hay chống IDOR: vẫn kiểm quyền 2 lớp, trả 404 NOT_FOUND ngoài phạm vi. |
| D17 | Lưu khóa chống gửi trùng Idempotency-Key ở tầng HTTP (QT10, U08) | Lưu trong Redis theo khóa idem:{userId}:{method}:{path}:{key}. SET NX trạng thái IN_PROGRESS với TTL ngắn khi bắt đầu. Biên nhận thành công giữ 24 giờ. API-35 dùng 60 giây cho IN_PROGRESS và tham chiếu phiên bản OFFICIAL bất biến đã commit để phát lại kết quả. Outbox dùng outbox_events.idempotency_key trong PostgreSQL cho tác vụ nền. | Bảng idempotency_keys riêng trong PostgreSQL cho mọi request HTTP | Chống bấm đúp và gửi lại an toàn trong 24 giờ, tự hết hạn bằng TTL Redis không làm phình PostgreSQL; tác vụ nền vẫn được bảo vệ bền vững bằng UNIQUE trên outbox_events. |
| D18 | Xác minh email trường ĐHĐN bằng OTP 6 số cho tài khoản Google cá nhân (QT1, U02, ADR-15) | Lưu hash mã OTP 6 số, school_email và số lần nhập sai trong Redis theo khóa verify_email:{userId} (TTL 10 phút, sai tối đa 5 lần hủy mã; rate-limit 60 giây/lần và 5 lần/giờ theo userId và school_email); sau khi khớp ghi users.school_email (partial UNIQUE) và verification_status = DOMAIN_VERIFIED | Bảng email_verification_codes trong PostgreSQL; magic link 1 chạm qua GET | OTP ngắn hạn tự hết hạn bằng TTL Redis; dùng OTP 6 số tránh lỗi Microsoft 365 Safe Links tự bấm trước link 1 lần; partial UNIQUE trên users.school_email chống 1 email trường xác minh nhiều tài khoản Gmail. |
| D19 | Thành viên và quyền NCKH | Thành viên theo project_id; chủ nhiệm, GVHD, đơn vị gắn trên hồ sơ. | Dùng đội thi bắt buộc | Cho phép đề tài độc lập. |
| D20 | Chuyển tiếp hai chiều | Tạo đích và liên kết trong cùng giao dịch. Nếu trùng, đọc đích đã tạo. | Sao chép tệp và danh sách thành viên | Hạn chế lộ tệp riêng và chống tạo trùng. |
| D21 | Rút Giám khảo, Cố vấn khỏi cuộc thi (N14) | Lời mời JUDGE/MENTOR đã ACCEPTED là bản ghi cấp vai trò. BTC rút bằng ACCEPTED → REVOKED, ghi revoked_at, revoked_by_id và audit_logs; giữ phân công đã khóa, điểm, COI và lịch sử cố vấn. | Bảng thành viên cuộc thi riêng; hoặc không cho rút | Thiết kế đã cấp quyền qua invitations, có accepted_by_id và trạng thái REVOKED; chỉ thêm 2 cột, một nguồn tra quyền cho Web và Realtime. |
