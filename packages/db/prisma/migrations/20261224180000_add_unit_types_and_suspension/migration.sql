-- T-543 (B10, A01, ADR-55): loại đơn vị mới, đơn vị được cấp chưa có người đại diện, tạm dừng đơn vị.
-- Dòng đã có giữ nguyên: chỉ nới ràng buộc và thêm cột cho phép trống.
ALTER TABLE "organizer_units" ALTER COLUMN "contact_user_id" DROP NOT NULL;
ALTER TABLE "organizer_units" ADD COLUMN "suspended_at" TIMESTAMPTZ(6),
ADD COLUMN "suspended_reason" TEXT,
ADD COLUMN "suspended_by_id" UUID;

-- AddForeignKey
ALTER TABLE "organizer_units" ADD CONSTRAINT "organizer_units_suspended_by_id_fkey" FOREIGN KEY ("suspended_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Viết tay: Prisma không mô tả được CHECK.
ALTER TABLE "organizer_units"
    DROP CONSTRAINT "organizer_units_unit_type_check",
    DROP CONSTRAINT "organizer_units_university_scope_check";
ALTER TABLE "organizer_units"
    ADD CONSTRAINT "organizer_units_unit_type_check"
        CHECK ("unit_type" IN ('CLUB', 'YOUTH_UNION', 'STUDENT_ASSOCIATION', 'FACULTY', 'UNIVERSITY',
            'YOUTH_UNION_BRANCH', 'STUDENT_ASSOC_BRANCH', 'EQUIVALENT_UNIT')),
    ADD CONSTRAINT "organizer_units_university_scope_check"
        CHECK ("university_id" IS NOT NULL
            OR "unit_type" IN ('YOUTH_UNION', 'STUDENT_ASSOCIATION', 'EQUIVALENT_UNIT')),
    -- Chỉ đơn vị đã duyệt mới tạm dừng được, và luôn có lý do.
    ADD CONSTRAINT "organizer_units_suspension_check"
        CHECK (("suspended_at" IS NULL AND "suspended_reason" IS NULL AND "suspended_by_id" IS NULL)
            OR ("suspended_at" IS NOT NULL AND "suspended_reason" IS NOT NULL
                AND btrim("suspended_reason") <> '' AND "status" = 'APPROVED'));

-- Đoàn Thanh niên và Hội Sinh viên ĐHĐN: mỗi loại một đơn vị gốc đã duyệt. Đoàn Cơ quan ĐHĐN có cấp trên
-- nên không tính. Lệnh này lỗi nếu CSDL đang có hai gốc cùng loại: gắn cấp trên cho đơn vị thừa rồi chạy lại.
CREATE UNIQUE INDEX "ux_organizer_units_udn_root" ON "organizer_units" ("unit_type")
WHERE "university_id" IS NULL AND "parent_id" IS NULL AND "status" = 'APPROVED'
    AND "unit_type" IN ('YOUTH_UNION', 'STUDENT_ASSOCIATION');
