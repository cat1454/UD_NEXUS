-- CreateTable
CREATE TABLE "research_competition_links" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "competition_id" UUID NOT NULL,
    "direction" VARCHAR(20) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_competition_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_research_links_project" ON "research_competition_links"("project_id");

-- CreateIndex
CREATE INDEX "idx_research_links_team" ON "research_competition_links"("team_id");

-- CreateIndex
CREATE INDEX "idx_research_links_competition" ON "research_competition_links"("competition_id");

-- CreateIndex
CREATE UNIQUE INDEX "ux_research_links_to_competition" ON "research_competition_links"("project_id", "competition_id") WHERE ((direction)::text = 'TO_COMPETITION'::text);

-- CreateIndex
CREATE UNIQUE INDEX "ux_research_links_to_research" ON "research_competition_links"("team_id") WHERE ((direction)::text = 'TO_RESEARCH'::text);

-- AddForeignKey
ALTER TABLE "research_competition_links" ADD CONSTRAINT "research_competition_links_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "research_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_competition_links" ADD CONSTRAINT "research_competition_links_team_id_competition_id_fkey" FOREIGN KEY ("team_id", "competition_id") REFERENCES "teams"("id", "competition_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_competition_links" ADD CONSTRAINT "research_competition_links_competition_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Viết tay: CHECK chiều chuyển tiếp theo Tab 3 (T-160, QT16, QT17).
ALTER TABLE "research_competition_links"
    ADD CONSTRAINT "research_competition_links_direction_check"
        CHECK ("direction" IN ('TO_COMPETITION', 'TO_RESEARCH'));
