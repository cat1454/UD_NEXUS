import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createSession } from "@/lib/auth/session";
import { managedCompetitionsWhere } from "@/lib/access/managed-competitions";
import { findViewerCompetition } from "@/lib/organizer/viewer-competition";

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

it("người chỉ thuộc BTC của một cuộc thi vẫn có không gian BTC, chỉ thấy cuộc thi được giao (T-439)", async () => {
  const p = db.prisma;
  const f = createTestFactories(p);
  const [collaborator, unitLead, outsider] = [await f.user(), await f.user(), await f.user()];
  const unit = await f.organizerUnit({ status: "APPROVED" });
  await p.organizerMember.createMany({
    data: [
      { organizerUnitId: unit.id, userId: unitLead.id, role: "LEAD" },
      { organizerUnitId: unit.id, userId: outsider.id, role: "COLLABORATOR" },
    ],
  });
  const assigned = await f.competition({ organizerUnitId: unit.id, createdById: unitLead.id });
  const other = await f.competition({ organizerUnitId: unit.id, createdById: unitLead.id });
  const key = { competitionId: assigned.id, userId: collaborator.id };
  await p.competitionOrganizer.create({ data: { ...key, role: "COLLABORATOR" } });
  const now = new Date();
  const { token } = await createSession(p, {
    userId: collaborator.id,
    systemRole: "STUDENT",
    userAgent: "vitest",
    now,
  });
  const managedBy = async (userId: string) =>
    (
      await p.competition.findMany({
        where: { ...managedCompetitionsWhere(userId), organizerUnitId: unit.id },
        select: { id: true },
      })
    )
      .map(({ id }) => id)
      .sort();
  const roleOf = async (userId: string, competitionId = assigned.id) =>
    (await findViewerCompetition(p, userId, competitionId))?.role;

  expect((await loadShellContext(p, token, now))?.viewer.organizer).toBe(true);
  expect(await managedBy(collaborator.id)).toEqual([assigned.id]);
  expect(await managedBy(unitLead.id)).toEqual([assigned.id, other.id].sort());
  // Cộng tác viên của đơn vị chưa được giao cuộc thi nào thì không thấy cuộc thi nào.
  expect(await managedBy(outsider.id)).toEqual([]);
  expect(await roleOf(collaborator.id)).toBe("COLLABORATOR");
  expect(await roleOf(collaborator.id, other.id)).toBeUndefined();
  expect(await roleOf(outsider.id)).toBeUndefined();
  expect(await roleOf(unitLead.id)).toBe("LEAD");

  await p.competitionOrganizer.updateMany({ where: key, data: { role: "LEAD" } });
  expect(await roleOf(collaborator.id)).toBe("LEAD");
  await p.competitionOrganizer.updateMany({ where: key, data: { revokedAt: now } });
  expect(await roleOf(collaborator.id)).toBeUndefined();
  expect(await managedBy(collaborator.id)).toEqual([]);
  expect((await loadShellContext(p, token, now))?.viewer.organizer).toBe(false);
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

  // Khu Giảng viên hiện với mọi cán bộ, kể cả khi chưa có đề tài (ADR-57).
  expect(await flags()).toEqual({ advisor: true, researchUnit: false });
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
