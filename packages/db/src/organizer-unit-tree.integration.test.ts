// Ràng buộc cây đơn vị ở tầng CSDL và dữ liệu có trước T-431. Cần DATABASE_URL.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { afterAll, beforeAll, expect, it } from "vitest";

import type { PrismaClient } from "./client";
import { createTestDatabase, type TestDatabase } from "./testing";
import { createTestFactories } from "./testing/factories";

const MIGRATIONS = [
  "20261223160000_add_organizer_unit_tree",
  "20261224180000_add_unit_types_and_suspension",
].map((name) => new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url));

/** Đưa bảng về đúng dạng trước T-431 để chạy lại các migration trên dữ liệu cũ. */
const REVERT = [
  `DROP INDEX "ux_organizer_units_udn_name", "ux_organizer_units_udn_root"`,
  `ALTER TABLE "organizer_units" DROP CONSTRAINT "organizer_units_unit_type_check",
     DROP CONSTRAINT "organizer_units_university_scope_check",
     DROP CONSTRAINT "organizer_units_parent_not_self_check",
     DROP CONSTRAINT "organizer_units_suspension_check",
     DROP COLUMN "suspended_at", DROP COLUMN "suspended_reason", DROP COLUMN "suspended_by_id",
     ALTER COLUMN "contact_user_id" SET NOT NULL,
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

  const statements = MIGRATIONS.flatMap((file) => readFileSync(file, "utf8").split(/;\s*$/m));
  for (const statement of statements) {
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

it("mỗi loại Đoàn, Hội chỉ một gốc cấp ĐHĐN đã duyệt; Ban/Đơn vị tương đương không giới hạn", async () => {
  const factories = createTestFactories(prisma);
  const contact = await factories.user();
  const createUdnUnit = (unitType: string, extra: { parentId?: string; status?: string } = {}) =>
    prisma.organizerUnit.create({
      data: {
        name: `${unitType} ${randomUUID()}`,
        unitType,
        status: "APPROVED",
        contactName: contact.fullName,
        contactEmail: contact.email,
        ...extra,
      },
    });
  const root = await createUdnUnit("YOUTH_UNION");
  await expect(createUdnUnit("YOUTH_UNION")).rejects.toMatchObject({ code: "P2002" });
  await createUdnUnit("YOUTH_UNION", { parentId: root.id });
  await createUdnUnit("YOUTH_UNION", { status: "PENDING" });
  await createUdnUnit("EQUIVALENT_UNIT");
  await createUdnUnit("EQUIVALENT_UNIT");
});

it("tạm dừng phải có lý do và chỉ áp dụng cho đơn vị đã duyệt", async () => {
  const factories = createTestFactories(prisma);
  const [approved, pending] = [
    await factories.organizerUnit({ status: "APPROVED" }),
    await factories.organizerUnit({ status: "PENDING" }),
  ];
  const suspend = (id: string, suspendedReason: string | null) =>
    prisma.organizerUnit.update({
      where: { id },
      data: { suspendedAt: new Date(), suspendedReason },
    });
  await expect(suspend(approved.id, null)).rejects.toThrow("organizer_units_suspension_check");
  await expect(suspend(approved.id, "  ")).rejects.toThrow("organizer_units_suspension_check");
  await expect(suspend(pending.id, "Lý do")).rejects.toThrow("organizer_units_suspension_check");
  await suspend(approved.id, "Lý do");
});
