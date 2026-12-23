-- T-117: đội bỏ một tệp đã nằm trong lần nộp trước ra khỏi hồ sơ. Bản ghi và tệp trong kho vẫn giữ
-- vì filesSnapshot của các phiên bản OFFICIAL/LINK_FIX cũ còn trỏ tới (D14).
ALTER TABLE "submission_files" ADD COLUMN "removed_at" TIMESTAMPTZ(6);
