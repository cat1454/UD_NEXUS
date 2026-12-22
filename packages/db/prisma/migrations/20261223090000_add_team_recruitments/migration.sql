-- Tin tuyển thành viên của đội và đơn đăng ký vào đội (U05, U06, T-423). API của đơn đăng ký ở T-424.
CREATE TABLE "team_recruitments" (
    "id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "needed_axis" VARCHAR(20) NOT NULL,
    "slots" SMALLINT NOT NULL,
    "apply_deadline" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'OPEN',
    "closed_reason" VARCHAR(30),
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_recruitments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "team_recruitments_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "team_recruitments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "team_recruitments_needed_axis_check" CHECK ("needed_axis" IN ('TECH_DATA', 'BUSINESS_MODEL', 'PEOPLE_EXPERIENCE', 'OPERATIONS_POLICY')),
    CONSTRAINT "team_recruitments_slots_check" CHECK ("slots" >= 1),
    CONSTRAINT "team_recruitments_status_check" CHECK ("status" IN ('OPEN', 'CLOSED')),
    CONSTRAINT "team_recruitments_closed_reason_check" CHECK ("closed_reason" IN ('CLOSED_BY_LEADER', 'SLOTS_FILLED', 'TEAM_FULL', 'TEAM_WITHDRAWN', 'REGISTRATION_CLOSED', 'APPLY_DEADLINE_PASSED')),
    CONSTRAINT "team_recruitments_closed_check" CHECK (("status" = 'CLOSED') = ("closed_reason" IS NOT NULL AND "closed_at" IS NOT NULL))
);

-- Mỗi đội tối đa một tin đang mở.
CREATE UNIQUE INDEX "ux_team_recruitments_open" ON "team_recruitments"("team_id") WHERE "status" = 'OPEN';
CREATE INDEX "idx_team_recruitments_status" ON "team_recruitments"("status", "created_at" DESC);

CREATE TABLE "team_applications" (
    "id" UUID NOT NULL,
    "recruitment_id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "applicant_id" UUID NOT NULL,
    "message" VARCHAR(500),
    "status" VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_applications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "team_applications_recruitment_id_fkey" FOREIGN KEY ("recruitment_id") REFERENCES "team_recruitments"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "team_applications_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "team_applications_applicant_id_fkey" FOREIGN KEY ("applicant_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "team_applications_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "team_applications_status_check" CHECK ("status" IN ('PENDING', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'CANCELLED')),
    CONSTRAINT "team_applications_decided_check" CHECK (("status" = 'PENDING') = ("decided_at" IS NULL))
);

-- Mỗi sinh viên tối đa một đơn đang chờ cho mỗi đội.
CREATE UNIQUE INDEX "ux_team_applications_pending" ON "team_applications"("team_id", "applicant_id") WHERE "status" = 'PENDING';
CREATE INDEX "idx_team_applications_recruitment" ON "team_applications"("recruitment_id", "status");
CREATE INDEX "idx_team_applications_applicant" ON "team_applications"("applicant_id", "status");
