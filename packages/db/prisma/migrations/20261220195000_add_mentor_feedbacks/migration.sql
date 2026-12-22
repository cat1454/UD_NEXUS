-- Biên bản góp ý của Cố vấn chuyên môn (J05, T-093).
-- Độc lập với điểm chấm chính thức; UNIQUE(booking_id) chặn ghi hai biên bản.
CREATE TABLE "mentor_feedbacks" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "mentor_id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "mentor_feedbacks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mentor_feedbacks_booking_id_key" ON "mentor_feedbacks"("booking_id");
CREATE INDEX "idx_mentor_feedbacks_team" ON "mentor_feedbacks"("team_id");

ALTER TABLE "mentor_feedbacks"
ADD CONSTRAINT "mentor_feedbacks_booking_id_fkey"
FOREIGN KEY ("booking_id") REFERENCES "mentor_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "mentor_feedbacks"
ADD CONSTRAINT "mentor_feedbacks_mentor_id_fkey"
FOREIGN KEY ("mentor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "mentor_feedbacks"
ADD CONSTRAINT "mentor_feedbacks_team_id_fkey"
FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
