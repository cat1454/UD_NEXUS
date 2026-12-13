-- T-054 · Nhóm bài nộp: submissions, submission_versions, submission_links, submission_files.
-- Phần đầu khớp với DDL do Prisma sinh từ prisma/schema.prisma.
-- Phần "Viết tay" ở cuối tệp chứa các ràng buộc CHECK mà Prisma chưa biểu diễn được,
-- lấy từ docs/design/03-thiet-ke-csdl.md và docs/design/data/db.json (gồm manifest D14).

-- CreateTable
CREATE TABLE "submissions" (
    "id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "round_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    "current_version_no" INTEGER NOT NULL DEFAULT 0,
    "submitted_version_no" INTEGER,
    "submitted_at" TIMESTAMPTZ(6),
    "submitted_by_id" UUID,
    "link_fix_deadline" TIMESTAMPTZ(6),
    "review_verdict" VARCHAR(20),
    "review_note" TEXT,
    "reviewed_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submission_versions" (
    "id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "version_no" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "source" VARCHAR(15) NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "submission_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submission_links" (
    "id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "field_key" VARCHAR(50) NOT NULL,
    "url" TEXT NOT NULL,
    "host" VARCHAR(255) NOT NULL,
    "check_status" VARCHAR(15) NOT NULL DEFAULT 'PENDING',
    "failure_reason" VARCHAR(100),
    "checked_at" TIMESTAMPTZ(6),
    "rechecked_before_judging_at" TIMESTAMPTZ(6),

    CONSTRAINT "submission_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submission_files" (
    "id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "storage_key" VARCHAR(255) NOT NULL,
    "original_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "scan_status" VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    "uploaded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "submission_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_submissions_round_status" ON "submissions"("round_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "submissions_team_id_round_id_key" ON "submissions"("team_id", "round_id");

-- CreateIndex
CREATE INDEX "idx_submission_versions_time" ON "submission_versions"("submission_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "submission_versions_submission_id_version_no_key" ON "submission_versions"("submission_id", "version_no");

-- CreateIndex
CREATE INDEX "idx_submission_links_status" ON "submission_links"("check_status");

-- CreateIndex
CREATE UNIQUE INDEX "submission_links_submission_id_field_key_key" ON "submission_links"("submission_id", "field_key");

-- CreateIndex
CREATE UNIQUE INDEX "submission_files_storage_key_key" ON "submission_files"("storage_key");

-- CreateIndex
CREATE INDEX "idx_submission_files_submission" ON "submission_files"("submission_id");

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_round_id_fkey" FOREIGN KEY ("round_id") REFERENCES "rounds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission_versions" ADD CONSTRAINT "submission_versions_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission_versions" ADD CONSTRAINT "submission_versions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission_links" ADD CONSTRAINT "submission_links_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission_files" ADD CONSTRAINT "submission_files_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission_files" ADD CONSTRAINT "submission_files_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Viết tay: CHECK theo Tab 3, D09 và D14 (VARCHAR + CHECK, JSONB object & manifest bất biến)
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "submissions"
    ADD CONSTRAINT "submissions_status_check"
        CHECK ("status" IN ('DRAFT', 'SUBMITTED', 'LINK_FIX_REQUIRED', 'UNDER_REVIEW')),
    ADD CONSTRAINT "submissions_current_version_no_check"
        CHECK ("current_version_no" >= 0),
    ADD CONSTRAINT "submissions_submitted_version_no_check"
        CHECK ("submitted_version_no" IS NULL OR "submitted_version_no" >= 1),
    ADD CONSTRAINT "submissions_review_verdict_check"
        CHECK ("review_verdict" IN ('OK', 'NEEDS_ATTENTION'));

ALTER TABLE "submission_versions"
    ADD CONSTRAINT "submission_versions_version_no_check"
        CHECK ("version_no" >= 1),
    ADD CONSTRAINT "submission_versions_source_check"
        CHECK ("source" IN ('AUTOSAVE', 'MANUAL', 'LOCAL_RECOVERY', 'OFFICIAL', 'LINK_FIX', 'DROP_TAKEAWAY')),
    ADD CONSTRAINT "submission_versions_content_object_check"
        CHECK (jsonb_typeof("content") = 'object'),
    ADD CONSTRAINT "submission_versions_official_manifest_check"
        CHECK (
            "source" NOT IN ('OFFICIAL', 'LINK_FIX')
            OR (
                jsonb_typeof("content" -> 'linksSnapshot') IS NOT DISTINCT FROM 'array'
                AND jsonb_typeof("content" -> 'filesSnapshot') IS NOT DISTINCT FROM 'array'
            )
        );

ALTER TABLE "submission_links"
    ADD CONSTRAINT "submission_links_url_https_check"
        CHECK ("url" LIKE 'https://%'),
    ADD CONSTRAINT "submission_links_check_status_check"
        CHECK ("check_status" IN ('PENDING', 'PUBLIC_OK', 'PRIVATE', 'BLOCKED_DOMAIN', 'UNREACHABLE'));

ALTER TABLE "submission_files"
    ADD CONSTRAINT "submission_files_mime_type_check"
        CHECK ("mime_type" IN (
            'application/pdf',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'image/png',
            'image/jpeg'
        )),
    ADD CONSTRAINT "submission_files_size_bytes_check"
        CHECK ("size_bytes" BETWEEN 1 AND 20971520),
    ADD CONSTRAINT "submission_files_scan_status_check"
        CHECK ("scan_status" IN ('PENDING', 'CLEAN', 'INFECTED'));
