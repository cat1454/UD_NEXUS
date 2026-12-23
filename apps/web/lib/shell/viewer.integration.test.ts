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

it("chỉ hiện không gian GVHD và đơn vị chủ trì khi đề tài đã tới lượt (T-164)", async () => {
  const p = db.prisma;
  const f = createTestFactories(p);
  const [lead, advisor, officer] = await Promise.all([
    f.user(),
    f.user({ systemRole: "STAFF" }),
    f.user({ systemRole: "STAFF" }),
  ]);
  const unit = await f.organizerUnit({ status: "APPROVED" });
  await p.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: officer.id, role: "LEAD" },
  });
  const project = await p.researchProject.create({
    data: {
      leadId: lead.id,
      advisorId: advisor.id,
      unitId: unit.id,
      title: "Quan trắc ngập úng",
      summary: "Mạng cảm biến",
      question: "Dự báo sớm bao lâu?",
      objective: "Cảnh báo trước 45 phút",
      method: "So sánh với trạm chuẩn",
    },
  });
  const now = new Date();
  const tokenOf = async (userId: string) =>
    (
      await createSession(p, {
        userId,
        systemRole: "STAFF",
        userAgent: "vitest",
        now,
      })
    ).token;
  const tokens = { advisor: await tokenOf(advisor.id), officer: await tokenOf(officer.id) };
  const flags = async () => {
    const [a, o] = await Promise.all([
      loadShellContext(p, tokens.advisor, now),
      loadShellContext(p, tokens.officer, now),
    ]);
    return { advisor: a?.viewer.advisor, researchUnit: o?.viewer.researchUnit };
  };

  expect(await flags()).toEqual({ advisor: false, researchUnit: false });
  await p.researchProject.update({
    where: { id: project.id },
    data: { status: "AWAITING_ADVISOR" },
  });
  expect(await flags()).toEqual({ advisor: true, researchUnit: false });
  await p.researchProject.update({
    where: { id: project.id },
    data: {
      status: "AWAITING_UNIT",
      decisions: { create: { actorId: advisor.id, stage: "ADVISOR", approved: true } },
    },
  });
  expect(await flags()).toEqual({ advisor: true, researchUnit: true });
  await p.organizerMember.updateMany({ where: { userId: officer.id }, data: { revokedAt: now } });
  expect(await flags()).toEqual({ advisor: true, researchUnit: false });
});
