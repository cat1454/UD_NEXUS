-- Yêu cầu trích xuất hoặc xóa dữ liệu cá nhân (U04, QT12, T-045).
CREATE TABLE "data_requests" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),
    "export_file_key" VARCHAR(255),
    "export_expires_at" TIMESTAMPTZ(6),
    "reject_reason" TEXT,

    CONSTRAINT "data_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "data_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "data_requests_kind_check" CHECK ("kind" IN ('EXPORT', 'DELETE')),
    CONSTRAINT "data_requests_status_check" CHECK ("status" IN ('PENDING', 'PROCESSING', 'DONE', 'REJECTED')),
    CONSTRAINT "data_requests_reject_reason_check" CHECK ("status" <> 'REJECTED' OR "reject_reason" IS NOT NULL)
);

-- Mỗi người chỉ có một yêu cầu đang mở mỗi loại (409 DATA_REQUEST_PENDING).
CREATE UNIQUE INDEX "ux_data_requests_open" ON "data_requests"("user_id", "kind") WHERE "status" IN ('PENDING', 'PROCESSING');
CREATE INDEX "idx_data_requests_status" ON "data_requests"("status", "requested_at");
