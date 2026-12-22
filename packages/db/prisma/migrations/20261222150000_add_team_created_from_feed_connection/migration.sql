-- T-123 · Bổ sung teams.created_from_feed_connection_id (FK feed_connections.id, ON DELETE SET NULL) theo Tab 3 (N07).
-- Cột cho phép NULL nên đội đã có giữ nguyên; đội nguồn FEED cũ không có liên kết để suy ra.

-- AlterTable
ALTER TABLE "teams" ADD COLUMN "created_from_feed_connection_id" UUID;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_created_from_feed_connection_id_fkey" FOREIGN KEY ("created_from_feed_connection_id") REFERENCES "feed_connections"("id") ON DELETE SET NULL ON UPDATE CASCADE;
