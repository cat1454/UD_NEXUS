-- Ảnh đội đạt giải trên trang kết quả công khai (G03, B09).
ALTER TABLE "competition_results" ADD COLUMN "photo_key" VARCHAR(255);

-- Viết tay: Prisma không mô tả được CHECK. Ảnh có người thật nên không được gắn trước khi công bố.
ALTER TABLE "competition_results"
    ADD CONSTRAINT "ck_results_photo"
        CHECK ("photo_key" IS NULL OR ("status" = 'PUBLISHED' AND "outcome" = 'AWARDED'));
