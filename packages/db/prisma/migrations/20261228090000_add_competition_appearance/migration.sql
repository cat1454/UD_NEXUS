-- Giao diện riêng của từng cuộc thi do Ban tổ chức chọn (B02). Dòng đã có giữ nguyên, dùng mặc định.
ALTER TABLE "competitions" ADD COLUMN "theme_color" VARCHAR(7),
ADD COLUMN "logo_file_key" VARCHAR(255),
ADD COLUMN "prize_emblem" VARCHAR(10) NOT NULL DEFAULT 'NONE',
ADD COLUMN "prize_image_file_key" VARCHAR(255);

-- Viết tay: Prisma không mô tả được CHECK.
ALTER TABLE "competitions"
    ADD CONSTRAINT "competitions_theme_color_check"
        CHECK ("theme_color" IS NULL OR "theme_color" ~ '^#[0-9a-f]{6}$'),
    ADD CONSTRAINT "competitions_prize_emblem_check"
        CHECK ("prize_emblem" IN ('NONE', 'MEDAL', 'CUP'));
