-- T-062: persisted manual faculty COI decisions and minimal mentor history for QT9.

ALTER TABLE "invitations"
ADD COLUMN "faculty_review_version" UUID,
ADD CONSTRAINT "ck_invitations_faculty_review_judge" CHECK (
    "faculty_review_version" IS NULL OR "kind" = 'JUDGE'
);

CREATE TABLE "judge_faculty_reviews" (
    "id" UUID NOT NULL,
    "competition_id" UUID NOT NULL,
    "judge_id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "evidence" VARCHAR(500) NOT NULL,
    "faculty_review_version" UUID NOT NULL,
    "reviewed_member_ids" UUID[] NOT NULL,
    "roster_member_ids" UUID[] NOT NULL,
    "reviewed_by_id" UUID NOT NULL,
    "reviewed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "judge_faculty_reviews_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ck_judge_faculty_reviews_status" CHECK ("status" IN ('CONFLICT', 'CLEARED')),
    CONSTRAINT "ck_judge_faculty_reviews_member_ids" CHECK (
        cardinality("reviewed_member_ids") > 0
        AND cardinality("roster_member_ids") > 0
        AND "reviewed_member_ids" <@ "roster_member_ids"
    )
);

CREATE FUNCTION prevent_judge_faculty_review_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'judge_faculty_reviews are append-only; UPDATE, DELETE and TRUNCATE are prohibited';
END;
$$;

CREATE TRIGGER judge_faculty_reviews_no_update_delete
    BEFORE UPDATE OR DELETE ON judge_faculty_reviews
    FOR EACH ROW EXECUTE FUNCTION prevent_judge_faculty_review_mutation();
CREATE TRIGGER judge_faculty_reviews_no_truncate
    BEFORE TRUNCATE ON judge_faculty_reviews
    FOR EACH STATEMENT EXECUTE FUNCTION prevent_judge_faculty_review_mutation();
REVOKE ALL ON FUNCTION prevent_judge_faculty_review_mutation() FROM PUBLIC;

CREATE TABLE "mentor_slots" (
    "id" UUID NOT NULL,
    "competition_id" UUID NOT NULL,
    "round_id" UUID,
    "mentor_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "meeting_link" VARCHAR(255),
    "is_cancelled" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "mentor_slots_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ck_mentor_slots_time" CHECK ("ends_at" > "starts_at")
);

CREATE TABLE "mentor_bookings" (
    "id" UUID NOT NULL,
    "slot_id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "round_id" UUID NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'BOOKED',
    "booked_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "mentor_bookings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ck_mentor_bookings_status" CHECK ("status" IN ('BOOKED', 'CANCELLED', 'DONE'))
);

CREATE INDEX "idx_judge_faculty_reviews_latest"
ON "judge_faculty_reviews"("competition_id", "judge_id", "team_id", "reviewed_at");
CREATE INDEX "idx_judge_faculty_reviews_reviewer"
ON "judge_faculty_reviews"("reviewed_by_id", "reviewed_at");
CREATE INDEX "idx_mentor_slots_time" ON "mentor_slots"("competition_id", "starts_at");
CREATE INDEX "idx_mentor_slots_mentor" ON "mentor_slots"("mentor_id");
CREATE INDEX "idx_mentor_bookings_team" ON "mentor_bookings"("team_id", "round_id");
CREATE UNIQUE INDEX "ux_mentor_booking_slot" ON "mentor_bookings"("slot_id")
WHERE (("status")::text = ANY ((ARRAY['BOOKED'::character varying, 'DONE'::character varying])::text[]));

ALTER TABLE "judge_faculty_reviews"
ADD CONSTRAINT "judge_faculty_reviews_competition_id_fkey"
FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "judge_faculty_reviews"
ADD CONSTRAINT "judge_faculty_reviews_judge_id_fkey"
FOREIGN KEY ("judge_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "judge_faculty_reviews"
ADD CONSTRAINT "judge_faculty_reviews_team_id_competition_id_fkey"
FOREIGN KEY ("team_id", "competition_id") REFERENCES "teams"("id", "competition_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "judge_faculty_reviews"
ADD CONSTRAINT "judge_faculty_reviews_reviewed_by_id_fkey"
FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "mentor_slots"
ADD CONSTRAINT "mentor_slots_competition_id_fkey"
FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mentor_slots"
ADD CONSTRAINT "mentor_slots_round_id_fkey"
FOREIGN KEY ("round_id") REFERENCES "rounds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mentor_slots"
ADD CONSTRAINT "mentor_slots_mentor_id_fkey"
FOREIGN KEY ("mentor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "mentor_bookings"
ADD CONSTRAINT "mentor_bookings_slot_id_fkey"
FOREIGN KEY ("slot_id") REFERENCES "mentor_slots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mentor_bookings"
ADD CONSTRAINT "mentor_bookings_team_id_fkey"
FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mentor_bookings"
ADD CONSTRAINT "mentor_bookings_round_id_fkey"
FOREIGN KEY ("round_id") REFERENCES "rounds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mentor_bookings"
ADD CONSTRAINT "mentor_bookings_booked_by_id_fkey"
FOREIGN KEY ("booked_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
