-- T-034 · Nhóm Phiên ghép đội: drop_sessions, drop_registrations, drop_rooms, drop_participants,
-- drop_messages, drop_reveal_choices, saved_connections.
-- Phần đầu khớp với DDL do Prisma sinh từ prisma/schema.prisma. Chưa tạo saved_connection_messages
-- và takeaway_cards (sau saved_connections trong Tab 3), cũng chưa thêm teams.created_from_room_id (T-099).
-- Phần "Viết tay" ở cuối tệp chứa các CHECK Prisma chưa biểu diễn được, lấy từ
-- docs/design/03-thiet-ke-csdl.md.

-- CreateTable
CREATE TABLE "drop_sessions" (
    "id" UUID NOT NULL,
    "competition_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "batch" SMALLINT NOT NULL DEFAULT 0,
    "status" VARCHAR(12) NOT NULL DEFAULT 'SCHEDULED',
    "is_trial" BOOLEAN NOT NULL DEFAULT false,
    "prompt_snapshot" TEXT NOT NULL,
    "random_seed" BIGINT,
    "matched_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "postponed_reason" VARCHAR(50),

    CONSTRAINT "drop_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drop_registrations" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "team_id" UUID,
    "university_id" UUID NOT NULL,
    "statement" TEXT NOT NULL,
    "primary_axis" VARCHAR(20) NOT NULL,
    "secondary_axis" VARCHAR(20),
    "filter_status" VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    "reject_reason" TEXT[],
    "confirmed_at" TIMESTAMPTZ(6),
    "has_priority" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "drop_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drop_rooms" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "kind" VARCHAR(15) NOT NULL,
    "team_id" UUID,
    "status" VARCHAR(12) NOT NULL DEFAULT 'DISCUSSING',
    "outcome" VARCHAR(16),
    "discussion_ends_at" TIMESTAMPTZ(6) NOT NULL,
    "choice_ends_at" TIMESTAMPTZ(6) NOT NULL,
    "prompt_cursor" SMALLINT NOT NULL DEFAULT 0,
    "created_team_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(6),

    CONSTRAINT "drop_rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drop_participants" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "registration_id" UUID,
    "side" VARCHAR(10) NOT NULL,
    "alias" VARCHAR(40) NOT NULL,
    "is_decider" BOOLEAN NOT NULL,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnected_at" TIMESTAMPTZ(6),
    "left_at" TIMESTAMPTZ(6),

    CONSTRAINT "drop_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drop_messages" (
    "id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "participant_id" UUID,
    "kind" VARCHAR(15) NOT NULL,
    "body" TEXT NOT NULL,
    "is_pinned" BOOLEAN NOT NULL DEFAULT false,
    "pii_flagged" BOOLEAN NOT NULL DEFAULT false,
    "is_hidden" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purge_after" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "drop_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drop_reveal_choices" (
    "room_id" UUID NOT NULL,
    "participant_id" UUID NOT NULL,
    "choice" VARCHAR(16) NOT NULL,
    "chosen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "drop_reveal_choices_pkey" PRIMARY KEY ("room_id","participant_id")
);

-- CreateTable
CREATE TABLE "saved_connections" (
    "id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'OPEN',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(6),

    CONSTRAINT "saved_connections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_drop_sessions_status_start" ON "drop_sessions"("status", "starts_at");

-- CreateIndex
CREATE INDEX "idx_drop_sessions_stats" ON "drop_sessions"("competition_id") WHERE (is_trial = false);

-- CreateIndex
CREATE UNIQUE INDEX "drop_sessions_competition_id_starts_at_batch_key" ON "drop_sessions"("competition_id", "starts_at", "batch");

-- CreateIndex
CREATE INDEX "idx_drop_reg_session" ON "drop_registrations"("session_id", "filter_status");

-- CreateIndex
CREATE INDEX "idx_drop_reg_user" ON "drop_registrations"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "drop_registrations_session_id_user_id_key" ON "drop_registrations"("session_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "ux_drop_reg_team" ON "drop_registrations"("session_id", "team_id") WHERE (team_id IS NOT NULL);

-- CreateIndex
CREATE INDEX "idx_drop_rooms_session" ON "drop_rooms"("session_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "drop_rooms_id_session_id_key" ON "drop_rooms"("id", "session_id");

-- CreateIndex
CREATE UNIQUE INDEX "ux_drop_room_team" ON "drop_rooms"("session_id", "team_id") WHERE (team_id IS NOT NULL);

-- CreateIndex
CREATE INDEX "idx_drop_participants_user" ON "drop_participants"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "drop_participants_id_room_id_key" ON "drop_participants"("id", "room_id");

-- CreateIndex
CREATE UNIQUE INDEX "drop_participants_session_id_user_id_key" ON "drop_participants"("session_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "drop_participants_room_id_user_id_key" ON "drop_participants"("room_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "drop_participants_room_id_alias_key" ON "drop_participants"("room_id", "alias");

-- CreateIndex
CREATE INDEX "idx_drop_messages_room_time" ON "drop_messages"("room_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_drop_messages_purge" ON "drop_messages"("purge_after");

-- CreateIndex
CREATE UNIQUE INDEX "saved_connections_room_id_key" ON "saved_connections"("room_id");

-- CreateIndex
CREATE INDEX "idx_saved_conn_expiry" ON "saved_connections"("status", "expires_at");

-- AddForeignKey
ALTER TABLE "drop_sessions" ADD CONSTRAINT "drop_sessions_competition_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_registrations" ADD CONSTRAINT "drop_registrations_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "drop_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_registrations" ADD CONSTRAINT "drop_registrations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_registrations" ADD CONSTRAINT "drop_registrations_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_registrations" ADD CONSTRAINT "drop_registrations_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "universities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_rooms" ADD CONSTRAINT "drop_rooms_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "drop_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_rooms" ADD CONSTRAINT "drop_rooms_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_rooms" ADD CONSTRAINT "drop_rooms_created_team_id_fkey" FOREIGN KEY ("created_team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_participants" ADD CONSTRAINT "drop_participants_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "drop_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_participants" ADD CONSTRAINT "drop_participants_room_id_session_id_fkey" FOREIGN KEY ("room_id", "session_id") REFERENCES "drop_rooms"("id", "session_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_participants" ADD CONSTRAINT "drop_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_participants" ADD CONSTRAINT "drop_participants_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "drop_registrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_messages" ADD CONSTRAINT "drop_messages_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "drop_rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_messages" ADD CONSTRAINT "drop_messages_participant_id_room_id_fkey" FOREIGN KEY ("participant_id", "room_id") REFERENCES "drop_participants"("id", "room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_reveal_choices" ADD CONSTRAINT "drop_reveal_choices_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "drop_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drop_reveal_choices" ADD CONSTRAINT "drop_reveal_choices_participant_id_room_id_fkey" FOREIGN KEY ("participant_id", "room_id") REFERENCES "drop_participants"("id", "room_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_connections" ADD CONSTRAINT "saved_connections_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "drop_rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Viết tay: CHECK theo Tab 3
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "drop_sessions"
    ADD CONSTRAINT "drop_sessions_batch_check"
        CHECK ("batch" IN (0, 1)),
    ADD CONSTRAINT "drop_sessions_status_check"
        CHECK ("status" IN ('SCHEDULED', 'COLLECTING', 'MATCHING', 'DISCUSSING', 'CHOOSING', 'CLOSED', 'POSTPONED'));

ALTER TABLE "drop_registrations"
    ADD CONSTRAINT "drop_registrations_kind_check"
        CHECK ("kind" IN ('INDIVIDUAL', 'TEAM')),
    ADD CONSTRAINT "drop_registrations_team_matches_kind_check"
        CHECK (("kind" = 'TEAM') = ("team_id" IS NOT NULL)),
    ADD CONSTRAINT "drop_registrations_statement_length_check"
        CHECK (char_length("statement") <= 250),
    ADD CONSTRAINT "drop_registrations_primary_axis_check"
        CHECK ("primary_axis" IN ('TECH_DATA', 'BUSINESS_MODEL', 'PEOPLE_EXPERIENCE', 'OPERATIONS_POLICY')),
    ADD CONSTRAINT "drop_registrations_secondary_axis_check"
        CHECK ("secondary_axis" IN ('TECH_DATA', 'BUSINESS_MODEL', 'PEOPLE_EXPERIENCE', 'OPERATIONS_POLICY')),
    ADD CONSTRAINT "drop_registrations_secondary_axis_differs_check"
        CHECK ("secondary_axis" <> "primary_axis"),
    ADD CONSTRAINT "drop_registrations_filter_status_check"
        CHECK ("filter_status" IN ('PENDING', 'ACCEPTED', 'REJECTED')),
    ADD CONSTRAINT "drop_registrations_reject_reason_check"
        CHECK ("reject_reason" IS NULL OR (
            "reject_reason" <@ ARRAY['TOO_SHORT', 'DUPLICATE', 'COPIED_PROMPT', 'INAPPROPRIATE', 'PERSONAL_INFO']::TEXT[]
            AND array_position("reject_reason", NULL) IS NULL));

ALTER TABLE "drop_rooms"
    ADD CONSTRAINT "drop_rooms_kind_check"
        CHECK ("kind" IN ('ONE_ON_ONE', 'TEAM_CANDIDATE')),
    ADD CONSTRAINT "drop_rooms_team_matches_kind_check"
        CHECK (("kind" = 'TEAM_CANDIDATE') = ("team_id" IS NOT NULL)),
    ADD CONSTRAINT "drop_rooms_status_check"
        CHECK ("status" IN ('DISCUSSING', 'CHOOSING', 'ENDED_EARLY', 'CLOSED')),
    ADD CONSTRAINT "drop_rooms_outcome_check"
        CHECK ("outcome" IN ('TEAM_FORMED', 'CANDIDATE_JOINED', 'CONNECTION_SAVED', 'ENDED'));

ALTER TABLE "drop_participants"
    ADD CONSTRAINT "drop_participants_side_check"
        CHECK ("side" IN ('SOLO', 'TEAM', 'CANDIDATE'));

ALTER TABLE "drop_messages"
    ADD CONSTRAINT "drop_messages_kind_check"
        CHECK ("kind" IN ('USER', 'SYSTEM_PROMPT', 'SYSTEM_NOTICE')),
    ADD CONSTRAINT "drop_messages_participant_matches_kind_check"
        CHECK (("kind" = 'USER') = ("participant_id" IS NOT NULL)),
    ADD CONSTRAINT "drop_messages_body_length_check"
        CHECK (char_length("body") <= 1000);

ALTER TABLE "drop_reveal_choices"
    ADD CONSTRAINT "drop_reveal_choices_choice_check"
        CHECK ("choice" IN ('REVEAL', 'SAVE_CONNECTION', 'END'));

ALTER TABLE "saved_connections"
    ADD CONSTRAINT "saved_connections_status_check"
        CHECK ("status" IN ('OPEN', 'EXPIRED', 'CLOSED'));
