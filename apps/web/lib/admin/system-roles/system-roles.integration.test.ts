// API-182 (T-434) trên PostgreSQL thật: quyền gọi, tự đổi, đổi chéo đồng thời, hiệu lực ngay, audit.
import { verifyAuditLogIntegrity } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { listSystemRolesEndpoint, updateSystemRoleEndpoint } from "./endpoints";
import { createListSystemRolesHandler, createUpdateSystemRoleHandler } from "./handlers";

const NOW = new Date("2027-01-05T09:00:00.000Z");
const URL_BASE = "http://localhost:3000/api/v1/admin/system-roles";

let db: IsolatedTestDatabase;
let factories: TestFactories;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t434");
  factories = createTestFactories(db.prisma);
}, 120_000);
beforeEach(() => db.reset());
afterAll(async () => {
  await db?.drop();
});

async function login(systemRole: string, overrides: { fullName?: string } = {}) {
  const user = await factories.user({ systemRole, ...overrides });
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole,
    userAgent: "vitest-t434",
    now: NOW,
  });
  const headers = {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    [CSRF_HEADER]: deriveCsrfToken(session.token),
    "content-type": "application/json",
  };
  return { id: user.id, headers };
}

const deps = () => ({ prisma: () => db.prisma, now: () => NOW });

function change(
  actor: { headers: HeadersInit },
  userId: string,
  systemRole: string,
  reason = "Lý do",
) {
  return apiRoute(updateSystemRoleEndpoint, createUpdateSystemRoleHandler(deps()))(
    new Request(`${URL_BASE}/${userId}`, {
      method: "PATCH",
      headers: actor.headers,
      body: JSON.stringify({ systemRole, reason }),
    }),
    { params: Promise.resolve({ userId }) },
  );
}

function list(actor: { headers: HeadersInit }, query = "") {
  return apiRoute(
    listSystemRolesEndpoint,
    createListSystemRolesHandler(deps()),
  )(new Request(`${URL_BASE}${query}`, { headers: actor.headers }));
}

const roleOf = async (id: string) =>
  (await db.prisma.user.findUniqueOrThrow({ where: { id } })).systemRole;

describe("API-182 cấp và thu hồi vai trò hệ thống", () => {
  it("cấp rồi thu hồi có hiệu lực ngay với phiên đang mở và ghi audit kèm lý do", async () => {
    const admin = await login("ADMIN");
    const staff = await login("STAFF");
    expect((await list(staff)).status).toBe(403);

    expect((await change(admin, staff.id, "ADMIN", "Bổ sung người trực")).status).toBe(200);
    expect((await list(staff)).status).toBe(200);

    expect((await change(admin, staff.id, "STAFF", "Hết nhiệm vụ")).status).toBe(200);
    expect((await list(staff)).status).toBe(403);

    const audits = await db.prisma.auditLog.findMany({
      where: { targetId: staff.id },
      orderBy: { id: "asc" },
    });
    expect(audits).toMatchObject([
      {
        actorId: admin.id,
        action: "SYSTEM_ROLE_CHANGED",
        reason: "Bổ sung người trực",
        beforeData: { systemRole: "STAFF" },
        afterData: { systemRole: "ADMIN" },
      },
      { reason: "Hết nhiệm vụ", afterData: { systemRole: "STAFF" } },
    ]);
    expect((await verifyAuditLogIntegrity(db.prisma)).valid).toBe(true);
  });

  it.each(["STAFF", "STUDENT"])("%s gọi API nhận 403", async (role) => {
    const caller = await login(role);
    const target = await login("STAFF");
    expect((await list(caller)).status).toBe(403);
    expect((await change(caller, target.id, "ADMIN")).status).toBe(403);
    expect(await roleOf(target.id)).toBe("STAFF");
  });

  it("không tự đổi quyền của mình", async () => {
    const admin = await login("ADMIN");
    expect((await change(admin, admin.id, "STAFF")).status).toBe(403);
    expect(await roleOf(admin.id)).toBe("ADMIN");
  });

  it("hai Quản trị viên gỡ quyền của nhau cùng lúc thì vẫn còn đúng một người", async () => {
    for (let round = 0; round < 5; round += 1) {
      await db.reset();
      const a = await login("ADMIN");
      const b = await login("ADMIN");
      const statuses = await Promise.all([
        change(a, b.id, "STAFF").then((res) => res.status),
        change(b, a.id, "STAFF").then((res) => res.status),
      ]);
      expect(statuses.sort()).toEqual([200, 403]);
      expect(await db.prisma.user.count({ where: { systemRole: "ADMIN" } })).toBe(1);
    }
  });

  it("từ chối lý do trống, tài khoản lạ, vai trò không đổi và tài khoản bị khóa", async () => {
    const admin = await login("ADMIN");
    const staff = await login("STAFF");
    expect((await change(admin, staff.id, "ADMIN", "  ")).status).toBe(400);
    expect((await change(admin, "01940000-0000-7000-8000-00000000ffff", "ADMIN")).status).toBe(404);
    expect((await change(admin, staff.id, "STAFF")).status).toBe(409);
    await db.prisma.user.update({ where: { id: staff.id }, data: { accountStatus: "SUSPENDED" } });
    expect((await change(admin, staff.id, "ADMIN")).status).toBe(409);
    expect(await db.prisma.auditLog.count()).toBe(0);
  });

  it("không đổi vai trò của sinh viên còn đề tài và cán bộ đang hướng dẫn", async () => {
    const admin = await login("ADMIN");
    const student = await login("STUDENT");
    const advisor = await login("STAFF");
    const project = await db.prisma.researchProject.create({
      data: { leadId: student.id, advisorId: advisor.id, title: "Đề tài", summary: "Tóm tắt" },
    });
    expect((await change(admin, student.id, "STAFF")).status).toBe(409);
    expect((await change(admin, advisor.id, "ADMIN")).status).toBe(409);
    await db.prisma.researchProject.delete({ where: { id: project.id } });
    expect((await change(admin, student.id, "STAFF")).status).toBe(200);
  });

  it("tìm theo tên, lọc vai trò và không coi % là ký tự đại diện", async () => {
    const admin = await login("ADMIN", { fullName: "Trần Quản Trị" });
    await login("STAFF", { fullName: "Lê Cán Bộ" });
    const body = async (query: string) =>
      (await (await list(admin, query)).json()) as { data: { fullName: string }[] };
    expect((await body("?keyword=c%C3%A1n")).data.map((row) => row.fullName)).toEqual([
      "Lê Cán Bộ",
    ]);
    expect((await body("?systemRole=ADMIN")).data).toHaveLength(1);
    expect((await body("?keyword=%25")).data).toHaveLength(0);
  });

  it("thu hồi vai trò giảng viên thì đóng đề tài gợi ý, từ chối đơn đang chờ và báo sinh viên", async () => {
    const admin = await login("ADMIN");
    const advisor = await login("STAFF");
    const student = await login("STUDENT");
    const topic = await db.prisma.researchTopic.create({
      data: { advisorId: advisor.id, title: "Cảm biến ngập", summary: "Tóm tắt" },
    });
    const application = await db.prisma.researchTopicApplication.create({
      data: { topicId: topic.id, applicantId: student.id },
    });

    expect((await change(admin, advisor.id, "STUDENT")).status).toBe(200);

    expect(
      await db.prisma.researchTopic.findUniqueOrThrow({ where: { id: topic.id } }),
    ).toMatchObject({ status: "CLOSED" });
    expect(
      await db.prisma.researchTopicApplication.findUniqueOrThrow({ where: { id: application.id } }),
    ).toMatchObject({
      status: "DECLINED",
      decisionReason: "Người đăng không còn là giảng viên trên hệ thống.",
    });
    const [event] = await db.prisma.outboxEvent.findMany({ where: { aggregateId: topic.id } });
    expect(event?.payload).toMatchObject({
      type: "RESEARCH_TOPIC_DECLINED",
      recipientIds: [student.id],
    });
  });
});
