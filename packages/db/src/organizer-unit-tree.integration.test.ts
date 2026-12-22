// Ràng buộc cây đơn vị ở tầng CSDL và dữ liệu có trước T-431. Cần DATABASE_URL.
import { readFileSync } from "node:fs";

import { afterAll, beforeAll, expect, it } from "vitest";

import type { PrismaClient } from "./client";
import { createTestDatabase, type TestDatabase } from "./testing";
import { createTestFactories } from "./testing/factories";

const MIGRATION = new URL(
  "../prisma/migrations/20261223160000_add_organizer_unit_tree/migration.sql",
  import.meta.url,
);

/** Đưa bảng về đúng dạng trước T-431 để chạy lại migration trên dữ liệu cũ. */
const REVERT = [
  `DROP INDEX "ux_organizer_units_udn_name"`,
  `ALTER TABLE "organizer_units" DROP CONSTRAINT "organizer_units_unit_type_check",
     DROP CONSTRAINT "organizer_units_university_scope_check",
     DROP CONSTRAINT "organizer_units_parent_not_self_check",
     DROP COLUMN "parent_id",
     ALTER COLUMN "unit_type" SET DATA TYPE VARCHAR(15),
     ALTER COLUMN "university_id" SET NOT NULL`,
  `ALTER TABLE "organizer_units" ADD CONSTRAINT "organizer_units_unit_type_check"
     CHECK ("unit_type" IN ('CLUB', 'YOUTH_UNION', 'FACULTY', 'UNIVERSITY'))`,
];

let db: TestDatabase;
let prisma: PrismaClient;

beforeAll(async () => {
  db = await createTestDatabase("it_unit_tree_db");
  prisma = db.prisma;
}, 120_000);
afterAll(async () => {
  await db?.drop();
});

it("migration giữ nguyên đơn vị đã có và để trống cấp trên", async () => {
  const factories = createTestFactories(prisma);
  const units = await Promise.all(
    ["CLUB", "YOUTH_UNION", "FACULTY", "UNIVERSITY"].map((unitType) =>
      factories.organizerUnit({ unitType, status: "APPROVED" }),
    ),
  );
  for (const statement of REVERT) await prisma.$executeRawUnsafe(statement);

  for (const statement of readFileSync(MIGRATION, "utf8").split(/;\s*$/m)) {
    if (statement.trim() !== "") await prisma.$executeRawUnsafe(statement);
  }

  const after = await prisma.organizerUnit.findMany({ orderBy: { id: "asc" } });
  expect(after).toEqual(
    units
      .map((unit) => ({ ...unit, parentId: null }))
      .toSorted((left, right) => (left.id < right.id ? -1 : 1)),
  );
});

it("CSDL chặn tự làm cấp trên, bỏ trống trường sai loại và xóa đơn vị còn cấp dưới", async () => {
  const factories = createTestFactories(prisma);
  const parent = await factories.organizerUnit({ unitType: "STUDENT_ASSOCIATION" });
  const child = await factories.organizerUnit({ unitType: "CLUB" });
  const update = (data: { parentId?: string; universityId?: null }) =>
    prisma.organizerUnit.update({ where: { id: child.id }, data });

  await expect(update({ parentId: child.id })).rejects.toThrow(
    "organizer_units_parent_not_self_check",
  );
  await expect(update({ universityId: null })).rejects.toThrow(
    "organizer_units_university_scope_check",
  );
  await update({ parentId: parent.id });
  await expect(prisma.organizerUnit.delete({ where: { id: parent.id } })).rejects.toThrow();
});
