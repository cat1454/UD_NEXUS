-- T-082: mã tương quan của request ghi sự kiện Outbox, để log Worker nối với log HTTP.
ALTER TABLE "outbox_events" ADD COLUMN "correlation_id" VARCHAR(128);
