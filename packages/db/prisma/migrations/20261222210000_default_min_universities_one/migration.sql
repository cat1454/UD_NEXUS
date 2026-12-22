-- T-419: đổi mặc định liên trường sang tùy chọn (min_universities = 1), giữ nguyên cấu hình cuộc thi đã tạo.
ALTER TABLE "competitions" ALTER COLUMN "min_universities" SET DEFAULT 1;
