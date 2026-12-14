-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "competition_id" UUID,
    "organizer_unit_id" UUID,
    "email" VARCHAR(255) NOT NULL,
    "member_role" VARCHAR(12),
    "token_hash" CHAR(64) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "invited_by_id" UUID NOT NULL,
    "accepted_by_id" UUID,
    "accepted_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "judge_assignments" (
    "id" UUID NOT NULL,
    "competition_id" UUID NOT NULL,
    "round_id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "judge_id" UUID NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'ASSIGNED',
    "due_at" TIMESTAMPTZ(6),
    "assigned_by_id" UUID NOT NULL,
    "replaced_by_id" UUID,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "judge_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "judge_conflicts" (
    "id" UUID NOT NULL,
    "competition_id" UUID NOT NULL,
    "judge_id" UUID NOT NULL,
    "team_id" UUID,
    "kind" VARCHAR(20) NOT NULL,
    "faculty" VARCHAR(150),
    "reason" TEXT NOT NULL,
    "declared_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "judge_conflicts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scores" (
    "id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'DRAFT',
    "average" DECIMAL(4,2),
    "comment" TEXT,
    "locked_at" TIMESTAMPTZ(6),
    "unlocked_by_id" UUID,
    "unlock_reason" TEXT,

    CONSTRAINT "scores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "score_items" (
    "score_id" UUID NOT NULL,
    "criterion_id" UUID NOT NULL,
    "value" SMALLINT NOT NULL,
    "comment" TEXT,

    CONSTRAINT "score_items_pkey" PRIMARY KEY ("score_id","criterion_id")
);

-- CreateTable
CREATE TABLE "competition_results" (
    "id" UUID NOT NULL,
    "competition_id" UUID NOT NULL,
    "round_id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'STAGED',
    "outcome" VARCHAR(12) NOT NULL,
    "award_title" VARCHAR(100),
    "average_score" DECIMAL(4,2),
    "internal_rank" SMALLINT,
    "tie_break_note" TEXT,
    "public_summary" TEXT,
    "council_comment" TEXT,
    "certificate_key" VARCHAR(255),
    "post_choice" VARCHAR(16) NOT NULL DEFAULT 'NONE',
    "published_at" TIMESTAMPTZ(6),

    CONSTRAINT "competition_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" BIGSERIAL NOT NULL,
    "actor_id" UUID,
    "actor_role" VARCHAR(20),
    "action" VARCHAR(40) NOT NULL,
    "target_type" VARCHAR(30),
    "target_id" UUID,
    "reason" TEXT,
    "before_data" JSONB,
    "after_data" JSONB,
    "ip_address" INET,
    "correlation_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "prev_hash" CHAR(64) NOT NULL,
    "row_hash" CHAR(64) NOT NULL,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "aggregate_type" VARCHAR(30) NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "event_type" VARCHAR(40) NOT NULL,
    "payload" JSONB NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "available_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_by" VARCHAR(64),
    "locked_at" TIMESTAMPTZ(6),
    "processed_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");

-- CreateIndex
CREATE INDEX "idx_invitations_expiry" ON "invitations"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "ux_invitations_scope_accepted" ON "invitations"("kind", "competition_id", "accepted_by_id") WHERE (status = 'ACCEPTED' AND kind IN ('JUDGE','MENTOR'));

-- CreateIndex
CREATE INDEX "idx_judge_assign_comp_round" ON "judge_assignments"("competition_id", "round_id");

-- CreateIndex
CREATE INDEX "idx_judge_assignments_judge" ON "judge_assignments"("judge_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ux_assignment_active" ON "judge_assignments"("submission_id", "judge_id") WHERE (status <> 'REPLACED');

-- CreateIndex
CREATE INDEX "idx_judge_conflicts" ON "judge_conflicts"("competition_id", "judge_id");

-- CreateIndex
CREATE INDEX "idx_judge_conflicts_judge" ON "judge_conflicts"("judge_id");

-- CreateIndex
CREATE UNIQUE INDEX "scores_assignment_id_key" ON "scores"("assignment_id");

-- CreateIndex
CREATE INDEX "idx_scores_submission" ON "scores"("submission_id", "status");

-- CreateIndex
CREATE INDEX "idx_comp_results_comp" ON "competition_results"("competition_id", "status");

-- CreateIndex
CREATE INDEX "idx_results_team" ON "competition_results"("team_id");

-- CreateIndex
CREATE INDEX "idx_results_round_status" ON "competition_results"("round_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "competition_results_round_id_team_id_key" ON "competition_results"("round_id", "team_id");

-- CreateIndex
CREATE UNIQUE INDEX "audit_logs_row_hash_key" ON "audit_logs"("row_hash");

-- CreateIndex
CREATE INDEX "idx_audit_actor_time" ON "audit_logs"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_audit_action_time" ON "audit_logs"("action", "created_at");

-- CreateIndex
CREATE INDEX "idx_audit_target" ON "audit_logs"("target_type", "target_id");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_events_idempotency_key_key" ON "outbox_events"("idempotency_key");

-- CreateIndex
CREATE INDEX "idx_outbox_poll" ON "outbox_events"("status", "available_at") WHERE (status IN ('PENDING','PROCESSING'));

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_competition_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organizer_unit_id_fkey" FOREIGN KEY ("organizer_unit_id") REFERENCES "organizer_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_accepted_by_id_fkey" FOREIGN KEY ("accepted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "judge_assignments" ADD CONSTRAINT "judge_assignments_competition_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "judge_assignments" ADD CONSTRAINT "judge_assignments_round_id_fkey" FOREIGN KEY ("round_id") REFERENCES "rounds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "judge_assignments" ADD CONSTRAINT "judge_assignments_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "judge_assignments" ADD CONSTRAINT "judge_assignments_judge_id_fkey" FOREIGN KEY ("judge_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "judge_assignments" ADD CONSTRAINT "judge_assignments_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "judge_assignments" ADD CONSTRAINT "judge_assignments_replaced_by_id_fkey" FOREIGN KEY ("replaced_by_id") REFERENCES "judge_assignments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "judge_conflicts" ADD CONSTRAINT "judge_conflicts_competition_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "judge_conflicts" ADD CONSTRAINT "judge_conflicts_judge_id_fkey" FOREIGN KEY ("judge_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "judge_conflicts" ADD CONSTRAINT "judge_conflicts_team_id_competition_id_fkey" FOREIGN KEY ("team_id", "competition_id") REFERENCES "teams"("id", "competition_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scores" ADD CONSTRAINT "scores_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "judge_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scores" ADD CONSTRAINT "scores_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scores" ADD CONSTRAINT "scores_unlocked_by_id_fkey" FOREIGN KEY ("unlocked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "score_items" ADD CONSTRAINT "score_items_score_id_fkey" FOREIGN KEY ("score_id") REFERENCES "scores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "score_items" ADD CONSTRAINT "score_items_criterion_id_fkey" FOREIGN KEY ("criterion_id") REFERENCES "rubric_criteria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competition_results" ADD CONSTRAINT "competition_results_competition_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competition_results" ADD CONSTRAINT "competition_results_round_id_fkey" FOREIGN KEY ("round_id") REFERENCES "rounds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competition_results" ADD CONSTRAINT "competition_results_team_id_competition_id_fkey" FOREIGN KEY ("team_id", "competition_id") REFERENCES "teams"("id", "competition_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tab 3 (T-023). Prisma không mô tả được CHECK và chỉ mục trên biểu thức.
ALTER TABLE invitations
    ADD CONSTRAINT ck_invitations_target CHECK (
        (kind IN ('JUDGE', 'MENTOR') AND competition_id IS NOT NULL
            AND organizer_unit_id IS NULL AND member_role IS NULL)
        -- API-79 bắt buộc vai trò; organizer_members.role là NOT NULL.
        OR (kind = 'ORGANIZER_MEMBER' AND organizer_unit_id IS NOT NULL
            AND competition_id IS NULL AND member_role IS NOT NULL)
    ),
    ADD CONSTRAINT ck_invitations_member_role CHECK (member_role IN ('LEAD', 'COLLABORATOR')),
    ADD CONSTRAINT ck_invitations_email CHECK (email = lower(email)),
    ADD CONSTRAINT ck_invitations_status CHECK (status IN ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED')),
    ADD CONSTRAINT ck_invitations_revoked CHECK ((status = 'REVOKED') = (revoked_at IS NOT NULL));

CREATE UNIQUE INDEX ux_invitations_pending
    ON invitations (kind, COALESCE(competition_id, organizer_unit_id), LOWER(email))
    WHERE status = 'PENDING';

-- Dịch vụ kiểm tra cùng bài khi thay thế, COI và tư cách giám khảo trong transaction (QT9).
ALTER TABLE judge_assignments
    ADD CONSTRAINT ck_assignment_status CHECK (status IN ('ASSIGNED', 'IN_PROGRESS', 'LOCKED', 'REPLACED')),
    ADD CONSTRAINT ck_assignment_replacement CHECK (replaced_by_id <> id);

ALTER TABLE judge_conflicts
    ADD CONSTRAINT ck_judge_conflicts_kind CHECK (kind IN ('SAME_FACULTY', 'SUPERVISOR', 'OTHER')),
    ADD CONSTRAINT ck_judge_conflicts_scope CHECK (team_id IS NOT NULL OR faculty IS NOT NULL);

ALTER TABLE scores
    ADD CONSTRAINT ck_scores_status CHECK (status IN ('DRAFT', 'LOCKED', 'UNLOCKED')),
    ADD CONSTRAINT ck_scores_average CHECK (average BETWEEN 1 AND 10),
    ADD CONSTRAINT ck_scores_unlock CHECK (status <> 'UNLOCKED' OR unlock_reason IS NOT NULL);

ALTER TABLE score_items ADD CONSTRAINT ck_score_items_value CHECK (value BETWEEN 1 AND 10);

ALTER TABLE competition_results
    ADD CONSTRAINT ck_results_status CHECK (status IN ('STAGED', 'PUBLISHED')),
    ADD CONSTRAINT ck_results_outcome CHECK (outcome IN ('AWARDED', 'ADVANCED', 'ELIMINATED')),
    ADD CONSTRAINT ck_results_award CHECK (outcome <> 'AWARDED' OR award_title IS NOT NULL),
    ADD CONSTRAINT ck_results_average CHECK (average_score BETWEEN 1 AND 10),
    ADD CONSTRAINT ck_results_rank CHECK (internal_rank >= 1),
    ADD CONSTRAINT ck_results_choice CHECK (post_choice IN ('NONE', 'POST_TO_FEED', 'ARCHIVE_PRIVATE')),
    ADD CONSTRAINT ck_results_published CHECK ((status = 'PUBLISHED') = (published_at IS NOT NULL));

ALTER TABLE audit_logs
    ADD CONSTRAINT ck_audit_identity_reason CHECK (action <> 'IDENTITY_VIEWED' OR reason IS NOT NULL);

ALTER TABLE outbox_events
    ADD CONSTRAINT ck_outbox_status CHECK (status IN ('PENDING', 'PROCESSING', 'DONE', 'FAILED')),
    ADD CONSTRAINT ck_outbox_attempts CHECK (attempts BETWEEN 0 AND 10);


-- DEFAULT của PostgreSQL không được tham chiếu cột khác trên cùng dòng.
-- Prisma có thể truyền created_at từ đồng hồ ứng dụng, kể cả khi dùng @default(now()).
CREATE FUNCTION set_invitation_expiry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.expires_at := NEW.created_at + INTERVAL '7 days';
    RETURN NEW;
END;
$$;

CREATE TRIGGER invitations_default_expiry
    BEFORE INSERT ON invitations
    FOR EACH ROW WHEN (NEW.expires_at IS NULL)
    EXECUTE FUNCTION set_invitation_expiry();
