-- AlterTable
ALTER TABLE "competitions" ADD COLUMN     "council_required" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "rounds" ADD COLUMN     "approved_at" TIMESTAMPTZ(6),
ADD COLUMN     "approved_digest" VARCHAR(64),
ADD COLUMN     "chair_id" UUID,
ADD COLUMN     "council_reason" TEXT,
ADD COLUMN     "council_state" VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
ADD COLUMN     "council_version" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "draft_author_id" UUID,
ADD COLUMN     "return_reason" TEXT;

-- AddForeignKey
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_chair_id_fkey" FOREIGN KEY ("chair_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_draft_author_id_fkey" FOREIGN KEY ("draft_author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
