-- T-098 · takeaway_cards: Thẻ tổng kết riêng tư sau phiên ghép đội (N04, QT11). Khớp DDL Prisma.

-- CreateTable
CREATE TABLE "takeaway_cards" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "room_id" UUID,
    "prompt" TEXT NOT NULL,
    "own_statement" TEXT NOT NULL,
    "pinned_points" JSONB NOT NULL DEFAULT '[]',
    "is_public" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "takeaway_cards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_takeaway_user" ON "takeaway_cards"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "takeaway_cards_user_id_room_id_key" ON "takeaway_cards"("user_id", "room_id");

-- AddForeignKey
ALTER TABLE "takeaway_cards" ADD CONSTRAINT "takeaway_cards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "takeaway_cards" ADD CONSTRAINT "takeaway_cards_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "drop_rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
