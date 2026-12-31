-- Tệp minh chứng và logo của đơn vị tổ chức (A01). Hồ sơ đã có giữ nguyên đường dẫn minh chứng.
ALTER TABLE "organizer_units" ADD COLUMN "evidence_file_key" VARCHAR(255),
ADD COLUMN "evidence_file_name" VARCHAR(255),
ADD COLUMN "logo_file_key" VARCHAR(255);

-- Viết tay: Prisma không mô tả được CHECK.
ALTER TABLE "organizer_units"
    ADD CONSTRAINT "organizer_units_evidence_single_check"
        CHECK ("evidence_url" IS NULL OR "evidence_file_key" IS NULL),
    ADD CONSTRAINT "organizer_units_evidence_file_check"
        CHECK (("evidence_file_key" IS NULL) = ("evidence_file_name" IS NULL));
