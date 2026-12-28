-- Ảnh nền trang kết quả do Ban tổ chức tự thiết kế (B02, G03). Chưa có ảnh thì dùng nền theo màu cuộc thi.
ALTER TABLE "competitions" ADD COLUMN "results_background_file_key" VARCHAR(255);
