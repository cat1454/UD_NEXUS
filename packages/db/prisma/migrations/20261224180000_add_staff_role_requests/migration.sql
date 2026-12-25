-- ADR-57: yêu cầu cấp vai trò Cán bộ, giảng viên khi email trường không đủ để tự cấp.
CREATE TABLE "staff_role_requests" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    "decision_reason" VARCHAR(500),
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_role_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_role_requests_status_check"
      CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED')),
    CONSTRAINT "staff_role_requests_decision_check"
      CHECK (("status" = 'PENDING') = ("decided_at" IS NULL)),
    CONSTRAINT "staff_role_requests_reject_reason_check"
      CHECK ("status" <> 'REJECTED' OR "decision_reason" IS NOT NULL)
);

-- Mỗi tài khoản có tối đa một yêu cầu đang chờ.
CREATE UNIQUE INDEX "ux_staff_role_requests_pending" ON "staff_role_requests"("user_id")
  WHERE ((status)::text = 'PENDING'::text);
CREATE INDEX "idx_staff_role_requests_status" ON "staff_role_requests"("status", "created_at");
CREATE INDEX "idx_staff_role_requests_user" ON "staff_role_requests"("user_id", "created_at");

ALTER TABLE "staff_role_requests" ADD CONSTRAINT "staff_role_requests_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_role_requests" ADD CONSTRAINT "staff_role_requests_decided_by_id_fkey"
  FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
