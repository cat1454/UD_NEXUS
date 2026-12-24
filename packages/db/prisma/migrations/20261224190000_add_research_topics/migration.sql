-- ADR-58: đề tài gợi ý do giảng viên đăng và đơn ứng tuyển của sinh viên.
CREATE TABLE "research_topics" (
    "id" UUID NOT NULL,
    "advisor_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "summary" TEXT NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_topics_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "research_topics_status_check" CHECK ("status" IN ('OPEN', 'CLOSED'))
);

CREATE TABLE "research_topic_applications" (
    "id" UUID NOT NULL,
    "topic_id" UUID NOT NULL,
    "applicant_id" UUID NOT NULL,
    "message" VARCHAR(1000),
    "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "decision_reason" VARCHAR(500),
    "decided_at" TIMESTAMPTZ(6),
    "project_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_topic_applications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "research_topic_applications_status_check"
      CHECK ("status" IN ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN')),
    CONSTRAINT "research_topic_applications_decision_check"
      CHECK (("status" = 'PENDING') = ("decided_at" IS NULL)),
    CONSTRAINT "research_topic_applications_project_check"
      CHECK (("status" = 'ACCEPTED') = ("project_id" IS NOT NULL))
);

CREATE INDEX "idx_research_topics_status" ON "research_topics"("status", "created_at");
CREATE INDEX "idx_research_topics_advisor" ON "research_topics"("advisor_id", "created_at");
-- Rút đơn thì gửi lại được; bị từ chối thì không gửi lại vào cùng đề tài.
CREATE UNIQUE INDEX "ux_research_topic_applications_active"
  ON "research_topic_applications"("topic_id", "applicant_id")
  WHERE ((status)::text <> 'WITHDRAWN'::text);
CREATE UNIQUE INDEX "ux_research_topic_applications_accepted"
  ON "research_topic_applications"("topic_id") WHERE ((status)::text = 'ACCEPTED'::text);
CREATE UNIQUE INDEX "ux_research_topic_applications_project" ON "research_topic_applications"("project_id");
CREATE INDEX "idx_research_topic_applications_applicant"
  ON "research_topic_applications"("applicant_id", "created_at");

ALTER TABLE "research_topics" ADD CONSTRAINT "research_topics_advisor_id_fkey"
  FOREIGN KEY ("advisor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "research_topic_applications" ADD CONSTRAINT "research_topic_applications_topic_id_fkey"
  FOREIGN KEY ("topic_id") REFERENCES "research_topics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "research_topic_applications" ADD CONSTRAINT "research_topic_applications_applicant_id_fkey"
  FOREIGN KEY ("applicant_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "research_topic_applications" ADD CONSTRAINT "research_topic_applications_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "research_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
