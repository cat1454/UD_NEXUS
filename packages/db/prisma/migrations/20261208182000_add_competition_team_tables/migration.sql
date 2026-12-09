-- T-016 · Nhóm cuộc thi và đội: organizer_units, organizer_members, competitions, rounds,
-- rubric_criteria, teams, team_members.
-- Phần đầu khớp với DDL do Prisma sinh từ prisma/schema.prisma (chưa tạo teams.created_from_room_id
-- và teams.created_from_feed_connection_id; T-099 và T-123 bổ sung khi có bảng đích).
-- Phần "Viết tay" ở cuối tệp chứa các ràng buộc Prisma chưa biểu diễn được (CHECK, chỉ mục LOWER()),
-- lấy từ docs/design/03-thiet-ke-csdl.md.

-- CreateTable
CREATE TABLE "organizer_units" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "unit_type" VARCHAR(15) NOT NULL,
    "contact_user_id" UUID NOT NULL,
    "evidence_url" TEXT,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "review_note" TEXT,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contact_name" VARCHAR(120) NOT NULL,
    "contact_email" VARCHAR(255) NOT NULL,

    CONSTRAINT "organizer_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organizer_members" (
    "organizer_unit_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" VARCHAR(12) NOT NULL,
    "added_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "organizer_members_pkey" PRIMARY KEY ("organizer_unit_id","user_id")
);

-- CreateTable
CREATE TABLE "competitions" (
    "id" UUID NOT NULL,
    "organizer_unit_id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "template" VARCHAR(25) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    "field" VARCHAR(50),
    "registration_deadline" TIMESTAMPTZ(6) NOT NULL,
    "min_team_size" SMALLINT NOT NULL,
    "max_team_size" SMALLINT NOT NULL,
    "min_universities" SMALLINT NOT NULL DEFAULT 2,
    "rules_file_key" VARCHAR(255),
    "drop_prompt" TEXT,
    "drop_prompt_questions" JSONB NOT NULL DEFAULT '[]',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "eligibility_summary" TEXT,
    "prize_structure" TEXT,

    CONSTRAINT "competitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rounds" (
    "id" UUID NOT NULL,
    "competition_id" UUID NOT NULL,
    "seq" SMALLINT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'UPCOMING',
    "opens_at" TIMESTAMPTZ(6) NOT NULL,
    "submission_deadline" TIMESTAMPTZ(6) NOT NULL,
    "extension_count" SMALLINT NOT NULL DEFAULT 0,
    "judging_deadline" TIMESTAMPTZ(6),
    "mentor_sessions_per_team" SMALLINT,
    "mentoring_enabled" BOOLEAN NOT NULL DEFAULT false,
    "results_publish_at" TIMESTAMPTZ(6),
    "results_published_at" TIMESTAMPTZ(6),

    CONSTRAINT "rounds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rubric_criteria" (
    "id" UUID NOT NULL,
    "competition_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "tie_break_priority" SMALLINT NOT NULL,
    "display_order" SMALLINT NOT NULL,

    CONSTRAINT "rubric_criteria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams" (
    "id" UUID NOT NULL,
    "competition_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'RECRUITING',
    "source" VARCHAR(15) NOT NULL,
    "needed_axis" VARCHAR(20),
    "invite_code" CHAR(6),
    "invite_link_token_hash" CHAR(64),
    "invite_expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "project_summary" TEXT,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_members" (
    "id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "competition_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "role" VARCHAR(10) NOT NULL,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "left_at" TIMESTAMPTZ(6),
    "removed_by_id" UUID,

    CONSTRAINT "team_members_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_org_units_university" ON "organizer_units"("university_id");

-- CreateIndex
CREATE INDEX "idx_org_units_status" ON "organizer_units"("status", "created_at");

-- CreateIndex
CREATE INDEX "idx_org_members_user" ON "organizer_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "competitions_slug_key" ON "competitions"("slug");

-- CreateIndex
CREATE INDEX "idx_competitions_status_unit" ON "competitions"("status", "organizer_unit_id");

-- CreateIndex
CREATE INDEX "idx_competitions_field" ON "competitions"("field");

-- CreateIndex
CREATE INDEX "idx_competitions_reg_deadline" ON "competitions"("registration_deadline");

-- CreateIndex
CREATE INDEX "idx_rounds_status_deadline" ON "rounds"("status", "submission_deadline");

-- CreateIndex
CREATE UNIQUE INDEX "rounds_competition_id_seq_key" ON "rounds"("competition_id", "seq");

-- CreateIndex
CREATE INDEX "idx_rubric_competition" ON "rubric_criteria"("competition_id");

-- CreateIndex
CREATE UNIQUE INDEX "rubric_criteria_competition_id_tie_break_priority_key" ON "rubric_criteria"("competition_id", "tie_break_priority");

-- CreateIndex
CREATE INDEX "idx_teams_competition_status" ON "teams"("competition_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "teams_id_competition_id_key" ON "teams"("id", "competition_id");

-- CreateIndex
CREATE UNIQUE INDEX "ux_teams_invite_code_active" ON "teams"("invite_code") WHERE (invite_code IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "ux_teams_invite_link" ON "teams"("invite_link_token_hash") WHERE (invite_link_token_hash IS NOT NULL);

-- CreateIndex
CREATE INDEX "idx_team_members_user" ON "team_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "ux_team_members_active" ON "team_members"("team_id", "user_id") WHERE (left_at IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "ux_one_team_per_competition" ON "team_members"("competition_id", "user_id") WHERE (left_at IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "ux_team_one_leader" ON "team_members"("team_id") WHERE (((role)::text = 'LEADER'::text) AND (left_at IS NULL));

-- AddForeignKey
ALTER TABLE "organizer_units" ADD CONSTRAINT "organizer_units_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "universities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organizer_units" ADD CONSTRAINT "organizer_units_contact_user_id_fkey" FOREIGN KEY ("contact_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organizer_units" ADD CONSTRAINT "organizer_units_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organizer_members" ADD CONSTRAINT "organizer_members_organizer_unit_id_fkey" FOREIGN KEY ("organizer_unit_id") REFERENCES "organizer_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organizer_members" ADD CONSTRAINT "organizer_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organizer_members" ADD CONSTRAINT "organizer_members_added_by_id_fkey" FOREIGN KEY ("added_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitions" ADD CONSTRAINT "competitions_organizer_unit_id_fkey" FOREIGN KEY ("organizer_unit_id") REFERENCES "organizer_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitions" ADD CONSTRAINT "competitions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_competition_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rubric_criteria" ADD CONSTRAINT "rubric_criteria_competition_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_competition_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_team_id_competition_id_fkey" FOREIGN KEY ("team_id", "competition_id") REFERENCES "teams"("id", "competition_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_competition_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "universities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_removed_by_id_fkey" FOREIGN KEY ("removed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Viết tay: CHECK theo Tab 3 và D09 (VARCHAR + CHECK, giá trị VIẾT_HOA)
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "organizer_units"
    ADD CONSTRAINT "organizer_units_unit_type_check"
        CHECK ("unit_type" IN ('CLUB', 'YOUTH_UNION', 'FACULTY', 'UNIVERSITY')),
    ADD CONSTRAINT "organizer_units_status_check"
        CHECK ("status" IN ('PENDING', 'NEEDS_INFO', 'APPROVED', 'REJECTED')),
    ADD CONSTRAINT "organizer_units_review_note_required_check"
        CHECK ("status" NOT IN ('NEEDS_INFO', 'REJECTED') OR NULLIF(BTRIM("review_note"), '') IS NOT NULL);

ALTER TABLE "organizer_members"
    ADD CONSTRAINT "organizer_members_role_check"
        CHECK ("role" IN ('LEAD', 'COLLABORATOR'));

ALTER TABLE "competitions"
    ADD CONSTRAINT "competitions_template_check"
        CHECK ("template" IN ('HACKATHON_48H', 'STARTUP_3_ROUNDS', 'DIGITAL_TRANSFORMATION')),
    ADD CONSTRAINT "competitions_status_check"
        CHECK ("status" IN ('DRAFT', 'PUBLISHED', 'JUDGING', 'RESULTS_STAGED', 'RESULTS_PUBLISHED', 'ARCHIVED')),
    ADD CONSTRAINT "competitions_min_team_size_check"
        CHECK ("min_team_size" >= 1),
    ADD CONSTRAINT "competitions_max_team_size_check"
        CHECK ("max_team_size" >= "min_team_size"),
    ADD CONSTRAINT "competitions_min_universities_positive_check"
        CHECK ("min_universities" >= 1),
    ADD CONSTRAINT "competitions_min_universities_lte_max_team_size_check"
        CHECK ("min_universities" <= "max_team_size");

ALTER TABLE "rounds"
    ADD CONSTRAINT "rounds_seq_check"
        CHECK ("seq" >= 1),
    ADD CONSTRAINT "rounds_status_check"
        CHECK ("status" IN ('UPCOMING', 'OPEN', 'CLOSED', 'JUDGING', 'DONE')),
    ADD CONSTRAINT "rounds_submission_deadline_after_opens_check"
        CHECK ("submission_deadline" > "opens_at"),
    ADD CONSTRAINT "rounds_extension_count_check"
        CHECK ("extension_count" BETWEEN 0 AND 1),
    ADD CONSTRAINT "rounds_mentor_sessions_per_team_check"
        CHECK ("mentor_sessions_per_team" > 0);

ALTER TABLE "teams"
    ADD CONSTRAINT "teams_status_check"
        CHECK ("status" IN ('RECRUITING', 'ELIGIBLE', 'WITHDRAWN')),
    ADD CONSTRAINT "teams_source_check"
        CHECK ("source" IN ('DIRECT', 'DROP_SESSION', 'FEED', 'RESEARCH')),
    ADD CONSTRAINT "teams_needed_axis_check"
        CHECK ("needed_axis" IN ('TECH_DATA', 'BUSINESS_MODEL', 'PEOPLE_EXPERIENCE', 'OPERATIONS_POLICY')),
    ADD CONSTRAINT "teams_invite_code_format_check"
        CHECK ("invite_code" ~ '^[0-9A-HJKMNP-TV-Z]{6}$'),
    ADD CONSTRAINT "teams_invite_expires_at_required_check"
        CHECK ("invite_code" IS NULL OR "invite_expires_at" IS NOT NULL);

ALTER TABLE "team_members"
    ADD CONSTRAINT "team_members_role_check"
        CHECK ("role" IN ('LEADER', 'MEMBER'));

-- ---------------------------------------------------------------------------------------------
-- Viết tay: UNIQUE không phân biệt hoa thường theo Tab 3
-- ---------------------------------------------------------------------------------------------

CREATE UNIQUE INDEX "ux_organizer_units_university_name"
    ON "organizer_units" ("university_id", LOWER("name"));

CREATE UNIQUE INDEX "ux_teams_competition_name"
    ON "teams" ("competition_id", LOWER("name"));
