-- CreateTable
CREATE TABLE "research_decisions" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "stage" VARCHAR(12) NOT NULL,
    "approved" BOOLEAN NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_research_decisions_project_time" ON "research_decisions"("project_id", "created_at");

-- AddForeignKey
ALTER TABLE "research_decisions" ADD CONSTRAINT "research_decisions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "research_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_decisions" ADD CONSTRAINT "research_decisions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Viết tay: CHECK theo Tab 3 (T-155, QT14); trạng thái và lý do trả về bắt buộc.
ALTER TABLE "research_decisions"
    ADD CONSTRAINT "research_decisions_stage_check"
        CHECK ("stage" IN ('ADVISOR', 'UNIT')),
    ADD CONSTRAINT "research_decisions_reason_check"
        CHECK ("approved" OR NULLIF(btrim("reason", E' \t\r\n'), '') IS NOT NULL);

