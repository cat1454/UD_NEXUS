// Nhắc hạn và tự duyệt sau 15 ngày (ADR-55) trên PostgreSQL thật.
import { recordUnitReview, type PrismaClient } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createUnitReviewJobs } from "./review-jobs";

const NOW = new Date("2026-12-24T08:00:00.000Z");
const DAY_MS = 86_400_000;
const daysAgo = (days: number, extraMs = 0) => new Date(NOW.getTime() - days * DAY_MS - extraMs);

let db: IsolatedTestDatabase;
let prisma: PrismaClient;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t543_review");
  prisma = db.prisma;
}, 120_000);
beforeEach(async () => db.reset());
afterAll(async () => db?.drop());

const jobsAt = (now: Date = NOW) => {
  const error = vi.fn();
  const jobs = createUnitReviewJobs({
    prisma: () => prisma,
    now: () => now,
    logger: { info: vi.fn(), error },
  });
  return { ...jobs, error };
};

async function setup(child: { submittedAt: Date; status?: string; hasParent?: boolean }) {
  const f = createTestFactories(prisma);
  const { id: universityId } = await f.university();
  const [parentLead, childLead, member] = [await f.user(), await f.user(), await f.user()];
  const parent = await f.organizerUnit({ universityId, unitType: "STUDENT_ASSOCIATION" });
  const unit = await f.organizerUnit({
    universityId,
    unitType: "CLUB",
    status: child.status ?? "PENDING",
    reviewNote: child.status === "NEEDS_INFO" ? "Bổ sung" : null,
    submittedAt: child.submittedAt,
    parentId: child.hasParent === false ? null : parent.id,
    contactUserId: childLead.id,
  });
  await prisma.organizerMember.createMany({
    data: [
      { organizerUnitId: parent.id, userId: parentLead.id, role: "LEAD" },
      { organizerUnitId: unit.id, userId: childLead.id, role: "LEAD" },
      { organizerUnitId: unit.id, userId: member.id, role: "COLLABORATOR" },
    ],
  });
  const read = () => prisma.organizerUnit.findUniqueOrThrow({ where: { id: unit.id } });
  const events = async () =>
    (await prisma.outboxEvent.findMany({ orderBy: { createdAt: "asc" } })).map(
      ({ payload }) => payload as { title: string; recipientIds: string[] },
    );
  return { parent, unit, parentLead, childLead, member, read, events };
}

describe("nhắc hạn", () => {
  it("chưa tới 3 ngày cuối thì không nhắc; tới hạn nhắc Chủ trì cấp trên đúng một lần", async () => {
    const s = await setup({ submittedAt: daysAgo(12) });
    expect(await jobsAt(new Date(NOW.getTime() - 1)).sweep()).toEqual({ approved: 0, reminded: 0 });
    expect(await jobsAt().sweep()).toEqual({ approved: 0, reminded: 1 });
    expect(await jobsAt(new Date(NOW.getTime() + DAY_MS)).sweep()).toEqual({
      approved: 0,
      reminded: 0,
    });
    expect(await s.events()).toMatchObject([{ recipientIds: [s.parentLead.id] }]);
    expect((await s.read()).status).toBe("PENDING");
  });

  it("gửi lại hồ sơ thì được nhắc lại một lần nữa", async () => {
    const s = await setup({ submittedAt: daysAgo(12) });
    await jobsAt().sweep();
    await prisma.organizerUnit.update({ where: { id: s.unit.id }, data: { submittedAt: NOW } });
    const later = new Date(NOW.getTime() + 12 * DAY_MS);
    await Promise.all([jobsAt(later).sweep(), jobsAt(later).sweep()]);
    expect(await s.events()).toHaveLength(2);
  });
});

describe("tự duyệt", () => {
  it("đúng 15 ngày vẫn chờ, quá 15 ngày thì duyệt, ghi nhật ký hệ thống và báo hai phía", async () => {
    const s = await setup({ submittedAt: daysAgo(15) });
    expect((await jobsAt().sweep()).approved).toBe(0);
    expect((await s.read()).status).toBe("PENDING");
    await prisma.outboxEvent.deleteMany();

    const overdue = new Date(NOW.getTime() + 1);
    expect(await jobsAt(overdue).sweep()).toEqual({ approved: 1, reminded: 0 });
    expect(await s.read()).toMatchObject({
      status: "APPROVED",
      reviewedById: null,
      reviewedAt: overdue,
    });
    expect(await prisma.auditLog.findMany()).toMatchObject([
      { action: "ORGANIZER_UNIT_APPROVED", actorId: null, actorRole: "SYSTEM" },
    ]);
    const [toChild, toParent] = await s.events();
    expect(toChild?.recipientIds.toSorted()).toEqual([s.childLead.id, s.member.id].toSorted());
    expect(toParent?.recipientIds).toEqual([s.parentLead.id]);
  });

  it("chạy lặp và chạy song song chỉ một quyết định, một nhật ký, một lượt thông báo", async () => {
    const s = await setup({ submittedAt: daysAgo(15, 1) });
    const results = await Promise.all([1, 2, 3].map(() => jobsAt().sweep()));
    expect(results.reduce((sum, { approved }) => sum + approved, 0)).toBe(1);
    await jobsAt().sweep();
    expect(await prisma.auditLog.count()).toBe(1);
    expect(await s.events()).toHaveLength(2);
  });

  it("trùng lúc cấp trên quyết định thì chỉ một quyết định được ghi", async () => {
    const s = await setup({ submittedAt: daysAgo(15, 1) });
    const manual = prisma.$transaction((tx) =>
      recordUnitReview(tx, {
        unitId: s.unit.id,
        decision: "REJECT",
        reason: "Không hợp lệ",
        actor: { id: s.parentLead.id, role: "STUDENT" },
        correlationId: null,
        now: NOW,
      }),
    );
    const [auditId, { approved }] = await Promise.all([manual, jobsAt().sweep()]);
    expect(Number(auditId !== null) + approved).toBe(1);
    expect((await s.read()).status).toBe(approved === 1 ? "APPROVED" : "REJECTED");
    expect(await prisma.auditLog.count()).toBe(1);
  });

  it.each<[string, { status?: string; hasParent?: boolean }]>([
    ["cần bổ sung", { status: "NEEDS_INFO" }],
    ["chưa có cấp trên", { hasParent: false }],
  ])("không tự duyệt hồ sơ %s", async (_name, child) => {
    const s = await setup({ submittedAt: daysAgo(40), ...child });
    expect(await jobsAt().sweep()).toEqual({ approved: 0, reminded: 0 });
    expect((await s.read()).status).toBe(child.status ?? "PENDING");
  });

  it("không tự duyệt khi cấp trên đang tạm dừng", async () => {
    const s = await setup({ submittedAt: daysAgo(40) });
    await prisma.organizerUnit.update({
      where: { id: s.parent.id },
      data: { suspendedAt: NOW, suspendedReason: "Sai phạm" },
    });
    expect(await jobsAt().sweep()).toEqual({ approved: 0, reminded: 0 });
    expect((await s.read()).status).toBe("PENDING");
    expect(await s.events()).toEqual([]);
  });
});
