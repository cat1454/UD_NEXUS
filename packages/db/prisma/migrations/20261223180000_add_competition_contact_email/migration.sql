-- T-440: email liên hệ công khai của cuộc thi. Chỉ để hiển thị, không cấp quyền đăng nhập hay quyền BTC.
ALTER TABLE "competitions" ADD COLUMN "contact_email" VARCHAR(254);

-- Bỏ trống phải là NULL; định dạng đầy đủ kiểm ở máy chủ, CHECK này chặn chuỗi rỗng và khoảng trắng.
ALTER TABLE "competitions" ADD CONSTRAINT "competitions_contact_email_check"
  CHECK ("contact_email" IS NULL OR "contact_email" ~ '^[^@[:space:]]+@[^@[:space:]]+$');
