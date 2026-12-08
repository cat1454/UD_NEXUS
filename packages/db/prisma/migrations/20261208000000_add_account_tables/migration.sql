-- T-011 · Nhóm tài khoản: universities, email_domains, users, auth_sessions, consent_records.
-- Phần đầu do `prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script` sinh ra.
-- Phần "Viết tay" ở cuối tệp chứa ràng buộc Prisma chưa biểu diễn được (CHECK, chỉ mục theo biểu thức),
-- lấy từ docs/design/03-thiet-ke-csdl.md. Prisma không đọc các ràng buộc này nên không sinh lệnh xóa chúng.

-- CreateTable
CREATE TABLE "universities" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "universities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_domains" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "domain" VARCHAR(255) NOT NULL,
    "account_type" VARCHAR(10) NOT NULL,
    "provider" VARCHAR(10) NOT NULL,
    "tenant_id" VARCHAR(64),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_domains_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "school_email" VARCHAR(255),
    "full_name" VARCHAR(150) NOT NULL,
    "auth_provider" VARCHAR(10) NOT NULL,
    "provider_subject" VARCHAR(255) NOT NULL,
    "system_role" VARCHAR(10) NOT NULL DEFAULT 'STUDENT',
    "university_id" UUID,
    "student_code" VARCHAR(20),
    "verification_status" VARCHAR(20) NOT NULL,
    "verified_by_id" UUID,
    "verified_at" TIMESTAMPTZ(6),
    "account_status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    "anon_restricted_until" TIMESTAMPTZ(6),
    "is_ready_for_team" BOOLEAN NOT NULL DEFAULT false,
    "thinking_axes_public" BOOLEAN NOT NULL DEFAULT false,
    "anonymized_at" TIMESTAMPTZ(6),
    "bio" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "csrf_secret_hash" CHAR(64) NOT NULL,
    "idle_timeout_minutes" INTEGER,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "absolute_expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_reason" VARCHAR(20),
    "ip_address" INET,
    "user_agent" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_records" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" VARCHAR(20) NOT NULL,
    "policy_version" VARCHAR(20) NOT NULL,
    "granted_at" TIMESTAMPTZ(6) NOT NULL,
    "withdrawn_at" TIMESTAMPTZ(6),
    "ip_address" INET,

    CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "universities_code_key" ON "universities"("code");

-- CreateIndex
CREATE INDEX "idx_email_domains_university" ON "email_domains"("university_id");

-- CreateIndex
CREATE INDEX "idx_users_university" ON "users"("university_id");

-- CreateIndex
CREATE INDEX "idx_users_account_status" ON "users"("account_status");

-- CreateIndex
CREATE UNIQUE INDEX "users_auth_provider_provider_subject_key" ON "users"("auth_provider", "provider_subject");

-- CreateIndex
CREATE UNIQUE INDEX "ux_users_student_code" ON "users"("university_id", "student_code") WHERE (student_code IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_token_hash_key" ON "auth_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "idx_auth_sessions_user_active" ON "auth_sessions"("user_id") WHERE (revoked_at IS NULL);

-- CreateIndex
CREATE INDEX "idx_auth_sessions_expires" ON "auth_sessions"("expires_at");

-- CreateIndex
CREATE INDEX "idx_consent_user" ON "consent_records"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "consent_records_user_id_purpose_policy_version_key" ON "consent_records"("user_id", "purpose", "policy_version");

-- AddForeignKey
ALTER TABLE "email_domains" ADD CONSTRAINT "email_domains_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "universities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_domains" ADD CONSTRAINT "email_domains_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "universities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_verified_by_id_fkey" FOREIGN KEY ("verified_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Viết tay: CHECK theo D09 (VARCHAR + CHECK, giá trị VIẾT_HOA)
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "universities"
    ADD CONSTRAINT "universities_code_uppercase" CHECK ("code" = UPPER("code"));

ALTER TABLE "email_domains"
    ADD CONSTRAINT "email_domains_domain_lowercase" CHECK ("domain" = LOWER("domain")),
    ADD CONSTRAINT "email_domains_account_type_check" CHECK ("account_type" IN ('STUDENT', 'STAFF')),
    ADD CONSTRAINT "email_domains_provider_check" CHECK ("provider" IN ('GOOGLE', 'MICROSOFT'));

ALTER TABLE "users"
    ADD CONSTRAINT "users_email_lowercase" CHECK ("email" = LOWER("email")),
    ADD CONSTRAINT "users_school_email_lowercase" CHECK ("school_email" = LOWER("school_email")),
    ADD CONSTRAINT "users_auth_provider_check" CHECK ("auth_provider" IN ('GOOGLE', 'MICROSOFT')),
    ADD CONSTRAINT "users_system_role_check" CHECK ("system_role" IN ('STUDENT', 'STAFF', 'ADMIN')),
    ADD CONSTRAINT "users_verification_status_check"
        CHECK ("verification_status" IN ('DOMAIN_VERIFIED', 'UNVERIFIED', 'MANUALLY_VERIFIED')),
    ADD CONSTRAINT "users_account_status_check"
        CHECK ("account_status" IN ('ACTIVE', 'ANON_RESTRICTED', 'SUSPENDED'));

ALTER TABLE "auth_sessions"
    ADD CONSTRAINT "auth_sessions_absolute_after_expires" CHECK ("absolute_expires_at" >= "expires_at"),
    ADD CONSTRAINT "auth_sessions_revoked_reason_check"
        CHECK ("revoked_reason" IN ('LOGOUT', 'ACCOUNT_LOCKED', 'EXPIRED', 'ADMIN'));

ALTER TABLE "consent_records"
    ADD CONSTRAINT "consent_records_purpose_check"
        CHECK ("purpose" IN ('CORE_PROCESSING', 'STUDENT_CODE', 'CHAT_HISTORY'));

-- ---------------------------------------------------------------------------------------------
-- Viết tay: UNIQUE không phân biệt hoa thường (QT1). CHECK chữ thường ở trên đã chặn dữ liệu sai;
-- chỉ mục LOWER() giữ đúng thiết kế và cho phép truy vấn WHERE LOWER(email) = LOWER($1) dùng chỉ mục.
-- ---------------------------------------------------------------------------------------------

CREATE UNIQUE INDEX "ux_email_domains_domain" ON "email_domains" (LOWER("domain"));

CREATE UNIQUE INDEX "ux_users_email" ON "users" (LOWER("email"));

-- Chống một email trường xác minh cho nhiều tài khoản (409 SCHOOL_EMAIL_TAKEN, ADR-15).
CREATE UNIQUE INDEX "ux_users_school_email" ON "users" (LOWER("school_email"))
    WHERE "school_email" IS NOT NULL;
