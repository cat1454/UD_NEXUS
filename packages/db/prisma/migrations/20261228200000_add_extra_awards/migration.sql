-- Giải phụ trao thêm sau khi công bố (B09, G03). Kết quả chính giữ nguyên nên nằm ở bảng riêng.
CREATE TABLE "extra_awards" (
    "id" UUID NOT NULL,
    "result_id" UUID NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "extra_awards_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "extra_awards_result_id_title_key" ON "extra_awards"("result_id", "title");

ALTER TABLE "extra_awards" ADD CONSTRAINT "extra_awards_result_id_fkey"
    FOREIGN KEY ("result_id") REFERENCES "competition_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Viết tay: Prisma không mô tả được CHECK.
ALTER TABLE "extra_awards"
    ADD CONSTRAINT "ck_extra_awards_title" CHECK (btrim("title") <> '');
