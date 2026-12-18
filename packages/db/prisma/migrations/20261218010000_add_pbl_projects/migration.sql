-- T-050 · pbl_projects: Đồ án học phần theo dự án trên Hồ sơ năng lực (U03).

-- CreateTable
CREATE TABLE "pbl_projects" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "course_name" VARCHAR(150),
    "year" SMALLINT,
    "semester" VARCHAR(50),
    "summary" TEXT,
    "link_url" TEXT,
    "source" VARCHAR(12) NOT NULL DEFAULT 'MANUAL',
    "competition_id" UUID,
    "is_public" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pbl_projects_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pbl_projects_year_check" CHECK ("year" IS NULL OR ("year" BETWEEN 2000 AND 2100)),
    CONSTRAINT "pbl_projects_source_check" CHECK ("source" IN ('MANUAL', 'SUGGESTED'))
);

-- CreateIndex
CREATE INDEX "idx_pbl_user" ON "pbl_projects"("user_id");

-- AddForeignKey
ALTER TABLE "pbl_projects" ADD CONSTRAINT "pbl_projects_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pbl_projects" ADD CONSTRAINT "pbl_projects_competition_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
