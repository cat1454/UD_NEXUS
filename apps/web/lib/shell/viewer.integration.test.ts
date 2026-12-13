import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createSession } from "@/lib/auth/session";
import { loadShellContext } from "./viewer";

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase("it_t039");
}, 120000);
afterAll(async () => {
  await db?.drop();
});
it("điều hướng đọc đúng phiên và loại quyền đã thu hồi", async () => {
  const p = db.prisma;
  const f = createTestFactories(p);
  const user = await f.user();
  const uni = await f.university();
  const unit = await p.organizerUnit.create({
    data: {
      universityId: uni.id,
      name: "Ban tổ chức",
      unitType: "CLUB",
      contactUserId: user.id,
      contactName: user.fullName,
      contactEmail: user.email,
    },
  });
  await p.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: user.id, role: "LEAD" },
  });
  const now = new Date();
  const { token } = await createSession(p, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest",
    now,
  });
  expect(await loadShellContext(p, "missing", now)).toBeNull();
  expect((await loadShellContext(p, token, now))?.viewer).toMatchObject({
    system: "STUDENT",
    organizer: true,
    advisor: false,
    researchUnit: false,
  });
  await p.organizerMember.updateMany({ where: { userId: user.id }, data: { revokedAt: now } });
  expect((await loadShellContext(p, token, now))?.viewer).toMatchObject({ organizer: false });
  await p.user.update({ where: { id: user.id }, data: { accountStatus: "SUSPENDED" } });
  expect((await loadShellContext(p, token, now))?.viewer).toMatchObject({
    suspended: true,
    organizer: false,
  });
  await p.authSession.updateMany({ where: { userId: user.id }, data: { revokedAt: now } });
  expect(await loadShellContext(p, token, now)).toBeNull();
});
