-- T-432 (ADR-44): mốc gửi hồ sơ gần nhất, để Quản trị ĐHĐN duyệt thay khi hồ sơ chờ quá 7 ngày.
ALTER TABLE "organizer_units" ADD COLUMN "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Hồ sơ cũ không lưu giờ gửi lại. Hồ sơ PENDING từng bị trả về lấy giờ thẩm định gần nhất làm mốc.
UPDATE "organizer_units"
SET "submitted_at" = CASE
    WHEN "status" = 'PENDING' THEN GREATEST("created_at", COALESCE("reviewed_at", "created_at"))
    ELSE "created_at"
END;
