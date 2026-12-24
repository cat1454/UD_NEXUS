-- T-543 (ADR-55): hồ sơ quá 15 ngày được hệ thống tự duyệt. Hồ sơ đang chờ tính lại từ lúc triển khai,
-- nếu không những hồ sơ cũ sẽ tự duyệt ngay ở lượt quét đầu tiên.
UPDATE "organizer_units" SET "submitted_at" = CURRENT_TIMESTAMP WHERE "status" = 'PENDING';
