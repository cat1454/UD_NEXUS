CREATE TABLE "moderation_reports" (
  "id" UUID NOT NULL,
  "reporter_id" UUID NOT NULL,
  "target_type" VARCHAR(30) NOT NULL,
  "target_id" UUID NOT NULL,
  "target_user_id" UUID NOT NULL,
  "reason_code" VARCHAR(20) NOT NULL,
  "detail" TEXT,
  "evidence_snapshot" JSONB NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  "resolved_by_id" UUID,
  "resolved_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "moderation_reports_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "moderation_reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "moderation_reports_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "moderation_reports_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "moderation_reports_target_type_check" CHECK ("target_type" IN ('FEED_POST','FEED_COMMENT','DROP_MESSAGE','SAVED_CONNECTION_MESSAGE','FEED_CONNECTION_MESSAGE')),
  CONSTRAINT "moderation_reports_reason_code_check" CHECK ("reason_code" IN ('SPAM','HARASSMENT','PERSONAL_INFO','IDEA_THEFT','INAPPROPRIATE','OTHER')),
  CONSTRAINT "moderation_reports_status_check" CHECK ("status" IN ('OPEN','AUTO_HIDDEN','RESOLVED_VIOLATION','RESOLVED_DISMISSED')),
  CONSTRAINT "moderation_reports_resolved_at_check" CHECK ("status" NOT IN ('RESOLVED_VIOLATION','RESOLVED_DISMISSED') OR "resolved_at" IS NOT NULL)
);

CREATE UNIQUE INDEX "ux_moderation_reports_reporter_target" ON "moderation_reports"("reporter_id", "target_type", "target_id");
CREATE INDEX "idx_reports_target" ON "moderation_reports"("target_type", "target_id");
CREATE INDEX "idx_reports_target_user" ON "moderation_reports"("target_user_id");
CREATE INDEX "idx_reports_status" ON "moderation_reports"("status", "created_at");

CREATE TABLE "sanctions" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "report_id" UUID,
  "level" VARCHAR(16) NOT NULL,
  "reason" TEXT NOT NULL,
  "starts_at" TIMESTAMPTZ(6) NOT NULL,
  "ends_at" TIMESTAMPTZ(6),
  "issued_by_id" UUID NOT NULL,
  "revoked_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sanctions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sanctions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "sanctions_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "moderation_reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "sanctions_issued_by_id_fkey" FOREIGN KEY ("issued_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "sanctions_level_check" CHECK ("level" IN ('WARNING', 'ANON_RESTRICT_7D', 'ACCOUNT_LOCK')),
  CONSTRAINT "sanctions_anon_restrict_ends_at_check" CHECK ("level" <> 'ANON_RESTRICT_7D' OR ("ends_at" IS NOT NULL AND "ends_at" = "starts_at" + INTERVAL '7 days')),
  CONSTRAINT "sanctions_account_lock_ends_at_check" CHECK ("level" <> 'ACCOUNT_LOCK' OR "ends_at" IS NULL)
);

CREATE INDEX "idx_sanctions_user" ON "sanctions"("user_id", "starts_at");

CREATE TABLE "appeals" (
  "id" UUID NOT NULL,
  "sanction_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "statement" TEXT NOT NULL,
  "status" VARCHAR(10) NOT NULL DEFAULT 'PENDING',
  "decided_by_id" UUID,
  "decision_note" TEXT,
  "decided_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "appeals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "appeals_sanction_id_fkey" FOREIGN KEY ("sanction_id") REFERENCES "sanctions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "appeals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "appeals_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "appeals_statement_length_check" CHECK (char_length("statement") <= 2000),
  CONSTRAINT "appeals_status_check" CHECK ("status" IN ('PENDING', 'ACCEPTED', 'REJECTED')),
  CONSTRAINT "appeals_decision_note_check" CHECK ("status" = 'PENDING' OR "decision_note" IS NOT NULL)
);

CREATE UNIQUE INDEX "ux_appeals_sanction" ON "appeals"("sanction_id");
CREATE INDEX "idx_appeals_user" ON "appeals"("user_id");
CREATE INDEX "idx_appeals_status" ON "appeals"("status", "created_at");
