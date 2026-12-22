-- CreateTable
CREATE TABLE "research_reports" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "object_key" TEXT NOT NULL,
    "submitted_by" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" VARCHAR(500),

    CONSTRAINT "research_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "research_acceptances" (
    "id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "outcome" VARCHAR(4) NOT NULL,
    "comment" TEXT NOT NULL,
    "decided_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ux_research_reports_project" ON "research_reports"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "ux_research_reports_object" ON "research_reports"("object_key");

-- CreateIndex
CREATE UNIQUE INDEX "ux_research_acceptances_report" ON "research_acceptances"("report_id");

-- AddForeignKey
ALTER TABLE "research_reports" ADD CONSTRAINT "research_reports_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "research_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_reports" ADD CONSTRAINT "research_reports_submitted_by_fkey" FOREIGN KEY ("submitted_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_acceptances" ADD CONSTRAINT "research_acceptances_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "research_reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_acceptances" ADD CONSTRAINT "research_acceptances_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Viết tay: CHECK theo Tab 3 (T-157, QT15); kết luận và nhận xét bắt buộc.
ALTER TABLE "research_acceptances"
    ADD CONSTRAINT "research_acceptances_outcome_check"
        CHECK ("outcome" IN ('PASS', 'FAIL')),
    ADD CONSTRAINT "research_acceptances_comment_check"
        CHECK (btrim("comment", E' \t\r\n') <> '');
