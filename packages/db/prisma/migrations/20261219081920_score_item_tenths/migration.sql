/*
  Warnings:

  - You are about to alter the column `value` on the `score_items` table. The data in that column could be lost. The data in that column will be cast from `SmallInt` to `Decimal(3,1)`.

*/
-- AlterTable
ALTER TABLE "score_items" ALTER COLUMN "value" SET DATA TYPE DECIMAL(3,1);
