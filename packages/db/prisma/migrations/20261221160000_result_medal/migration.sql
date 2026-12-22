-- Mức giải BTC chọn cho đội đạt giải (#359). Giải cũ giữ NULL.
ALTER TABLE "competition_results" ADD COLUMN "medal" VARCHAR(6);

ALTER TABLE "competition_results" ADD CONSTRAINT "ck_results_medal" CHECK (
  "medal" IS NULL OR ("medal" IN ('GOLD', 'SILVER', 'BRONZE') AND "outcome" = 'AWARDED')
);
