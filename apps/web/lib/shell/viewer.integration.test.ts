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

it.each(["ADMIN", "STAFF"] as const)(
  "gia hạn phiên %s khi mở trang (ADR-24)",
  async (systemRole) => {
    const p = db.prisma;
    const user = await createTestFactories(p).user({ systemRole });
    const now = new Date();
    const { token } = await createSession(p, {
      userId: user.id,
      systemRole,
      userAgent: "vitest",
      now,
    });
    const visit = (minutes: number) =>
      loadShellContext(p, token, new Date(now.getTime() + minutes * 60_000));

    expect((await visit(20))?.userId).toBe(user.id);
    expect((await visit(31))?.userId).toBe(user.id);
    expect(await visit(61)).toBeNull();
  },
);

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
    displayName: user.fullName.trim(),
  });
  // Sinh viên có vai trò BTC cũng dùng hạn nhàn rỗi 30 phút.
  const activeAt = new Date(now.getTime() + 20 * 60_000);
  expect((await loadShellContext(p, token, activeAt))?.viewer.organizer).toBe(true);
  const later = new Date(now.getTime() + 31 * 60_000);
  expect((await loadShellContext(p, token, later))?.viewer.organizer).toBe(true);
  await p.organizerMember.updateMany({ where: { userId: user.id }, data: { revokedAt: later } });
  expect((await loadShellContext(p, token, later))?.viewer).toMatchObject({ organizer: false });
  await p.user.update({ where: { id: user.id }, data: { accountStatus: "SUSPENDED" } });
  expect((await loadShellContext(p, token, later))?.viewer).toMatchObject({
    suspended: true,
    organizer: false,
  });
  await p.authSession.updateMany({ where: { userId: user.id }, data: { revokedAt: later } });
  expect(await loadShellContext(p, token, later)).toBeNull();
});
