// Vai trò BTC theo từng cuộc thi (T-435) trên PostgreSQL thật. Cần DATABASE_URL.
import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findAccessGrants } from "./access-grants";
import type { PrismaClient } from "./client";
import {
  demoteUnitCompetitionRoles,
  lockCompetitionOrganizerRoles,
  revokeUnitCompetitionRoles,
} from "./competition-organizers";
import { createTestDatabase, type TestDatabase } from "./testing";
import { createTestFactories } from "./testing/factories";

const MIGRATION = new URL(
  "../prisma/migrations/20261223120000_add_competition_organizers/migration.sql",
  import.meta.url,
);

let db: TestDatabase;
let prisma: PrismaClient;
let factories: ReturnType<typeof createTestFactories>;

beforeAll(async () => {
  db = await createTestDatabase("it_competition_organizers");
  prisma = db.prisma;
  factories = createTestFactories(prisma);
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

async function setup() {
  const unit = await factories.organizerUnit({});
  const [first, second, elsewhere] = [
    await factories.competition({ organizerUnitId: unit.id }),
    await factories.competition({ organizerUnitId: unit.id }),
    await factories.competition({}),
  ];
  const [lead, collaborator, revoked] = [
    await factories.user({}),
    await factories.user({}),
    await factories.user({}),
  ];
  await prisma.organizerMember.createMany({
    data: [
      { organizerUnitId: unit.id, userId: lead.id, role: "LEAD" },
      { organizerUnitId: unit.id, userId: collaborator.id, role: "COLLABORATOR" },
      { organizerUnitId: unit.id, userId: revoked.id, role: "LEAD", revokedAt: new Date() },
    ],
  });
  return { unit, first, second, elsewhere, lead, collaborator, revoked };
}

const rolesOf = (userId: string) =>
  prisma.competitionOrganizer.findMany({
    where: { userId },
    select: { competitionId: true, role: true, revokedAt: true },
    orderBy: { competitionId: "asc" },
  });

describe("migration giữ quyền trên cuộc thi đã có", () => {
  it("chép vai trò còn hiệu lực sang mọi cuộc thi của đơn vị, bỏ người đã thu hồi", async () => {
    const { first, second, lead, collaborator, revoked } = await setup();
    const sql = readFileSync(MIGRATION, "utf8");
    const backfill = sql.slice(sql.indexOf('INSERT INTO "competition_organizers"'));
    expect(backfill).toContain("ON CONFLICT DO NOTHING");

    await prisma.$executeRawUnsafe(backfill);
    await prisma.$executeRawUnsafe(backfill);

    const expected = (role: string) =>
      [first.id, second.id]
        .sort()
        .map((competitionId) => ({ competitionId, role, revokedAt: null }));
    await expect(rolesOf(lead.id)).resolves.toEqual(expected("LEAD"));
    await expect(rolesOf(collaborator.id)).resolves.toEqual(expected("COLLABORATOR"));
    await expect(rolesOf(revoked.id)).resolves.toEqual([]);
  });
});

describe("quyền theo cuộc thi", () => {
  it("mỗi người chỉ có một vai trò trong một cuộc thi và vai trò phải hợp lệ", async () => {
    const { first, collaborator, lead } = await setup();
    const data = { competitionId: first.id, userId: collaborator.id, role: "COLLABORATOR" };
    await prisma.competitionOrganizer.create({ data });
    await expect(
      prisma.competitionOrganizer.create({ data: { ...data, role: "LEAD" } }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.competitionOrganizer.create({
        data: { competitionId: first.id, userId: lead.id, role: "OWNER" },
      }),
    ).rejects.toThrow(/competition_organizers_role_check/);
  });

  it("findAccessGrants và khóa dòng chỉ trả vai trò chưa thu hồi", async () => {
    const { unit, first, second, collaborator } = await setup();
    await prisma.competitionOrganizer.createMany({
      data: [
        { competitionId: first.id, userId: collaborator.id, role: "LEAD" },
        {
          competitionId: second.id,
          userId: collaborator.id,
          role: "LEAD",
          revokedAt: new Date(),
        },
      ],
    });

    const grants = await findAccessGrants(prisma, collaborator.id);
    expect(grants.competitionOrganizers).toEqual([{ competitionId: first.id, role: "LEAD" }]);
    const read = (competitionId: string, lock: "SHARE" | "UPDATE") =>
      prisma.$transaction((tx) =>
        lockCompetitionOrganizerRoles(
          tx,
          { competitionId, organizerUnitId: unit.id, userId: collaborator.id },
          lock,
        ),
      );
    await expect(read(first.id, "SHARE")).resolves.toEqual({
      unitRole: "COLLABORATOR",
      competitionRole: "LEAD",
    });
    await expect(read(second.id, "UPDATE")).resolves.toEqual({
      unitRole: "COLLABORATOR",
      competitionRole: null,
    });
  });

  it("rời đơn vị hoặc bị hạ vai trò chỉ ảnh hưởng cuộc thi của đơn vị đó", async () => {
    const { unit, first, elsewhere, lead } = await setup();
    await prisma.competitionOrganizer.createMany({
      data: [first, elsewhere].map(({ id }) => ({
        competitionId: id,
        userId: lead.id,
        role: "LEAD",
      })),
    });
    const roleIn = async (competitionId: string) =>
      (await rolesOf(lead.id)).find((row) => row.competitionId === competitionId);

    await prisma.$transaction((tx) => demoteUnitCompetitionRoles(tx, unit.id, lead.id));
    await expect(roleIn(first.id)).resolves.toMatchObject({ role: "COLLABORATOR" });
    await expect(roleIn(elsewhere.id)).resolves.toMatchObject({ role: "LEAD", revokedAt: null });

    const now = new Date();
    await prisma.$transaction((tx) => revokeUnitCompetitionRoles(tx, unit.id, lead.id, now));
    await expect(roleIn(first.id)).resolves.toMatchObject({ revokedAt: now });
    await expect(roleIn(elsewhere.id)).resolves.toMatchObject({ revokedAt: null });
  });
});
