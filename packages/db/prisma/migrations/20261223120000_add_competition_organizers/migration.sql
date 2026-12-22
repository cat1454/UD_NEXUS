-- Vai trò Ban Tổ Chức theo từng cuộc thi (B10, N14, QT2, ADR-44, T-435).

-- CreateTable
CREATE TABLE "competition_organizers" (
    "competition_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" VARCHAR(12) NOT NULL,
    "added_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "competition_organizers_pkey" PRIMARY KEY ("competition_id","user_id")
);

-- CreateIndex
CREATE INDEX "idx_competition_organizers_user" ON "competition_organizers"("user_id");

-- AddForeignKey
ALTER TABLE "competition_organizers" ADD CONSTRAINT "competition_organizers_competition_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competition_organizers" ADD CONSTRAINT "competition_organizers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competition_organizers" ADD CONSTRAINT "competition_organizers_added_by_id_fkey" FOREIGN KEY ("added_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Viết tay: Prisma chưa biểu diễn được CHECK.
ALTER TABLE "competition_organizers" ADD CONSTRAINT "competition_organizers_role_check" CHECK ("role" IN ('LEAD', 'COLLABORATOR'));

-- Giữ quyền trên cuộc thi đã có: thành viên đơn vị còn hiệu lực nhận vai trò tương ứng.
INSERT INTO "competition_organizers" ("competition_id", "user_id", "role", "added_by_id")
SELECT c."id", m."user_id", m."role", m."added_by_id"
FROM "competitions" c
JOIN "organizer_members" m ON m."organizer_unit_id" = c."organizer_unit_id"
WHERE m."revoked_at" IS NULL
ON CONFLICT DO NOTHING;
