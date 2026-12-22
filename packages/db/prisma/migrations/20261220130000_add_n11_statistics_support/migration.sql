-- T-096: preserve provable first-review snapshots and index N11 source cohorts.
ALTER TABLE "submissions"
  ADD COLUMN "first_review_snapshot_status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "first_review_verdict" VARCHAR(20),
  ADD COLUMN "first_review_at" TIMESTAMPTZ(6);

-- Existing submitted records cannot prove which mutable verdict was the first one.
UPDATE "submissions"
SET "first_review_snapshot_status" = 'LEGACY_UNKNOWN'
WHERE "submitted_version_no" IS NOT NULL;

ALTER TABLE "submissions"
  ADD CONSTRAINT "ck_submissions_first_review_snapshot_status"
    CHECK ("first_review_snapshot_status" IN ('PENDING', 'SNAPSHOTTED', 'LEGACY_UNKNOWN', 'UNOBSERVABLE')),
  ADD CONSTRAINT "ck_submissions_first_review_snapshot_values"
    CHECK (
      ("first_review_snapshot_status" = 'SNAPSHOTTED'
        AND "first_review_verdict" IS NOT NULL
        AND "first_review_verdict" IN ('OK', 'NEEDS_ATTENTION')
        AND "first_review_at" IS NOT NULL)
      OR ("first_review_snapshot_status" = 'UNOBSERVABLE'
        AND "first_review_verdict" IS NULL AND "first_review_at" IS NOT NULL)
      OR ("first_review_snapshot_status" IN ('PENDING', 'LEGACY_UNKNOWN')
        AND "first_review_verdict" IS NULL
        AND "first_review_at" IS NULL)
    );

CREATE INDEX "idx_submissions_first_review_stats"
  ON "submissions" ("first_review_snapshot_status", "first_review_at");
CREATE INDEX "idx_competitions_created_at_stats" ON "competitions" ("created_at");
CREATE INDEX "idx_teams_created_source_stats" ON "teams" ("created_at", "source");
CREATE INDEX "idx_team_members_stats" ON "team_members" ("team_id", "left_at", "university_id");
CREATE INDEX "idx_drop_rooms_closed_stats" ON "drop_rooms" ("closed_at", "session_id");
CREATE INDEX "idx_drop_messages_created_stats" ON "drop_messages" ("created_at");
CREATE INDEX "idx_saved_conn_messages_created_stats" ON "saved_connection_messages" ("created_at");
CREATE INDEX "idx_audit_comp_publish_stats"
  ON "audit_logs" ("target_type", "target_id", "action", "created_at");
