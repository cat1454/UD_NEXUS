-- T-431 (B10, N14, ADR-44): cây đơn vị tổ chức. Dòng đã có giữ nguyên: parent_id NULL nghĩa là chưa gắn cấp trên.
ALTER TABLE "organizer_units" DROP CONSTRAINT "organizer_units_unit_type_check";
ALTER TABLE "organizer_units" ALTER COLUMN "unit_type" SET DATA TYPE VARCHAR(20);
ALTER TABLE "organizer_units" ALTER COLUMN "university_id" DROP NOT NULL;
ALTER TABLE "organizer_units" ADD COLUMN "parent_id" UUID;

-- CreateIndex
CREATE INDEX "idx_org_units_parent" ON "organizer_units"("parent_id");

-- AddForeignKey
ALTER TABLE "organizer_units" ADD CONSTRAINT "organizer_units_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "organizer_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Viết tay: Prisma không mô tả được CHECK và chỉ mục trên biểu thức.
ALTER TABLE "organizer_units"
    ADD CONSTRAINT "organizer_units_unit_type_check"
        CHECK ("unit_type" IN ('CLUB', 'YOUTH_UNION', 'STUDENT_ASSOCIATION', 'FACULTY', 'UNIVERSITY')),
    -- Chỉ Đoàn và Hội có đơn vị cấp ĐHĐN, không thuộc riêng trường nào.
    ADD CONSTRAINT "organizer_units_university_scope_check"
        CHECK ("university_id" IS NOT NULL OR "unit_type" IN ('YOUTH_UNION', 'STUDENT_ASSOCIATION')),
    ADD CONSTRAINT "organizer_units_parent_not_self_check" CHECK ("parent_id" <> "id");

-- ux_organizer_units_university_name không chặn tên trùng khi university_id là NULL.
CREATE UNIQUE INDEX "ux_organizer_units_udn_name"
    ON "organizer_units" (LOWER("name")) WHERE "university_id" IS NULL;
