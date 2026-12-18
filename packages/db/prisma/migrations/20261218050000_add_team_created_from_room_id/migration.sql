-- T-099 · Bổ sung teams.created_from_room_id (FK drop_rooms.id, ON DELETE SET NULL) theo Tab 3 (N04).

-- AlterTable
ALTER TABLE "teams" ADD COLUMN "created_from_room_id" UUID;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_created_from_room_id_fkey" FOREIGN KEY ("created_from_room_id") REFERENCES "drop_rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill có điều kiện cho đội DROP_SESSION cũ khi tồn tại đúng một phòng ONE_ON_ONE (TEAM_FORMED) trỏ tới đội.
UPDATE "teams" AS t
SET "created_from_room_id" = r."room_id"
FROM (
    SELECT "created_team_id", MIN("id"::text)::uuid AS "room_id"
    FROM "drop_rooms"
    WHERE "created_team_id" IS NOT NULL
      AND "kind" = 'ONE_ON_ONE'
      AND "outcome" = 'TEAM_FORMED'
    GROUP BY "created_team_id"
    HAVING COUNT(*) = 1
) AS r
WHERE t."id" = r."created_team_id"
  AND t."source" = 'DROP_SESSION'
  AND t."created_from_room_id" IS NULL;
