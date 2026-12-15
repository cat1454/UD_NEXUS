-- CreateTable
CREATE TABLE "research_projects" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "advisor_id" UUID,
    "unit_id" UUID,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "question" TEXT,
    "objective" TEXT,
    "method" TEXT,
    "status" VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "research_members" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_members_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_research_projects_lead_status" ON "research_projects"("lead_id", "status");

-- CreateIndex
CREATE INDEX "idx_research_projects_advisor_status" ON "research_projects"("advisor_id", "status");

-- CreateIndex
CREATE INDEX "idx_research_projects_unit_status" ON "research_projects"("unit_id", "status");

-- CreateIndex
CREATE INDEX "idx_research_members_user_status" ON "research_members"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ux_research_members_pair" ON "research_members"("project_id", "user_id");

-- AddForeignKey
ALTER TABLE "research_projects" ADD CONSTRAINT "research_projects_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_projects" ADD CONSTRAINT "research_projects_advisor_id_fkey" FOREIGN KEY ("advisor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_projects" ADD CONSTRAINT "research_projects_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "organizer_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_members" ADD CONSTRAINT "research_members_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "research_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_members" ADD CONSTRAINT "research_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Viết tay: CHECK theo Tab 3 (T-152, QT13–QT15); trạng thái dùng VARCHAR.
ALTER TABLE "research_projects"
    ADD CONSTRAINT "research_projects_status_check"
        CHECK ("status" IN ('DRAFT', 'AWAITING_ADVISOR', 'AWAITING_UNIT', 'ACTIVE', 'AWAITING_ACCEPTANCE', 'CLOSED')),
    ADD CONSTRAINT "research_projects_submitted_fields_check"
        CHECK (
            "status" = 'DRAFT'
            OR (
                "advisor_id" IS NOT NULL
                AND "unit_id" IS NOT NULL
                AND "question" IS NOT NULL
                AND "objective" IS NOT NULL
                AND "method" IS NOT NULL
            )
        );

ALTER TABLE "research_members"
    ADD CONSTRAINT "research_members_status_check"
        CHECK ("status" IN ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED'));
