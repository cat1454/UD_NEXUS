// API-205, API-206, API-207 và trạng thái trang liên kết (ADR-57) trên PostgreSQL thật.
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createUpdateSystemRoleHandler } from "@/lib/admin/system-roles/handlers";
import { updateSystemRoleEndpoint } from "@/lib/admin/system-roles/endpoints";
import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { loadLecturerLinkState } from "@/lib/lecturer/link-state";
import { createStaffRoleRequestEndpoint } from "@/lib/me/staff-role-endpoints";
import { createStaffRoleRequestHandler } from "@/lib/me/staff-role-handlers";

import { decideStaffRoleRequestEndpoint, listStaffRoleRequestsEndpoint } from "./endpoints";
import {
  createDecideStaffRoleRequestHandler,
  createListStaffRoleRequestsHandler,
} from "./handlers";

const NOW = new Date("2027-01-05T09:00:00.000Z");
const ORIGIN = "http://localhost:3000";
const SHARED_DOMAIN = "chung.udn.vn";
const STAFF_DOMAIN = "canbo.udn.vn";
const STUDENT_DOMAIN = "sv.udn.vn";

let db: IsolatedTestDatabase;
let factories: TestFactories;
let sequence = 0;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_adr57");
  factories = createTestFactories(db.prisma);
}, 120_000);
beforeEach(async () => {
  await db.reset();
  const shared = await db.prisma.university.create({ data: { code: "CHUNG", name: "Trường A" } });
  const split = await db.prisma.university.create({ data: { code: "RIENG", name: "Trường B" } });
  await db.prisma.emailDomain.createMany({
    data: [
      {
        universityId: shared.id,
        domain: SHARED_DOMAIN,
        accountType: "STUDENT",
        provider: "GOOGLE",
      },
      {
        universityId: split.id,
        domain: STUDENT_DOMAIN,
        accountType: "STUDENT",
        provider: "GOOGLE",
      },
      { universityId: split.id, domain: STAFF_DOMAIN, accountType: "STAFF", provider: "MICROSOFT" },
    ],
  });
});
afterAll(async () => {
  await db?.drop();
});

const deps = () => ({ prisma: () => db.prisma, now: () => NOW });

async function login(systemRole: string, schoolDomain?: string) {
  sequence += 1;
  const user = await factories.user({
    systemRole,
    ...(schoolDomain === undefined
      ? { verificationStatus: "UNVERIFIED", schoolEmail: null }
      : { verificationStatus: "DOMAIN_VERIFIED", schoolEmail: `u${sequence}@${schoolDomain}` }),
  });
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole,
    userAgent: "vitest-adr57",
    now: NOW,
  });
  return {
    id: user.id,
    headers: {
      cookie: `${SESSION_COOKIE}=${session.token}`,
      [CSRF_HEADER]: deriveCsrfToken(session.token),
      "content-type": "application/json",
    },
  };
}
type Actor = Awaited<ReturnType<typeof login>>;

const send = (actor: Actor) =>
  apiRoute(createStaffRoleRequestEndpoint, createStaffRoleRequestHandler(deps()))(
    new Request(`${ORIGIN}/api/v1/me/staff-role-requests`, {
      method: "POST",
      headers: actor.headers,
    }),
    { params: Promise.resolve({}) },
  );

const decide = (actor: Actor, requestId: string, decision: string, reason = "Đã đối chiếu") =>
  apiRoute(decideStaffRoleRequestEndpoint, createDecideStaffRoleRequestHandler(deps()))(
    new Request(`${ORIGIN}/api/v1/admin/staff-role-requests/${requestId}`, {
      method: "PATCH",
      headers: actor.headers,
      body: JSON.stringify({ decision, reason }),
    }),
    { params: Promise.resolve({ requestId }) },
  );

const list = (actor: Actor) =>
  apiRoute(
    listStaffRoleRequestsEndpoint,
    createListStaffRoleRequestsHandler(deps()),
  )(new Request(`${ORIGIN}/api/v1/admin/staff-role-requests`, { headers: actor.headers }));

const roleOf = async (id: string) =>
  (await db.prisma.user.findUniqueOrThrow({ where: { id } })).systemRole;

/** Thông báo đã xếp hàng cho một người: loại và đường dẫn. */
const noticesOf = async (userId: string) =>
  (await db.prisma.outboxEvent.findMany({ where: { aggregateId: userId } })).map(({ payload }) => {
    const { type, linkPath, body } = payload as { type: string; linkPath: string; body: string };
    return { type, linkPath, body };
  });

async function sentRequest(actor: Actor): Promise<string> {
  const response = await send(actor);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

describe("API-205: gửi yêu cầu", () => {
  it("nhận tên miền dùng chung, chỉ giữ một yêu cầu chờ kể cả khi gửi song song", async () => {
    const lecturer = await login("STUDENT", SHARED_DOMAIN);
    const statuses = (await Promise.all([send(lecturer), send(lecturer)])).map((r) => r.status);
    expect(statuses.sort()).toEqual([201, 409]);
    expect(await db.prisma.staffRoleRequest.count({ where: { userId: lecturer.id } })).toBe(1);
    expect(await roleOf(lecturer.id)).toBe("STUDENT");
    expect((await loadLecturerLinkState(db.prisma, lecturer.id)).kind).toBe("pending");
  });

  it("nhận tài khoản cũ đã xác minh bằng email cán bộ nhưng còn vai trò sinh viên", async () => {
    const lecturer = await login("STUDENT", STAFF_DOMAIN);
    expect((await loadLecturerLinkState(db.prisma, lecturer.id)).kind).toBe("request");
    expect((await send(lecturer)).status).toBe(201);
    expect(await roleOf(lecturer.id)).toBe("STUDENT");
  });

  it.each([
    ["chưa xác minh email trường", "STUDENT", undefined, "verify"],
    [
      "email sinh viên của trường có tên miền cán bộ riêng",
      "STUDENT",
      STUDENT_DOMAIN,
      "student-account",
    ],
    ["đã là cán bộ", "STAFF", STAFF_DOMAIN, null],
  ])("từ chối: %s", async (_name, role, domain, pageState) => {
    const actor = await login(role, domain);
    expect((await send(actor)).status).toBe(409);
    expect(await db.prisma.staffRoleRequest.count()).toBe(0);
    if (pageState !== null) {
      expect((await loadLecturerLinkState(db.prisma, actor.id)).kind).toBe(pageState);
    }
  });

  it("từ chối khi còn đề tài đang mở; Quản trị viên cũng không duyệt được", async () => {
    const admin = await login("ADMIN");
    const lecturer = await login("STUDENT", SHARED_DOMAIN);
    const requestId = await sentRequest(lecturer);
    await db.prisma.researchProject.create({
      data: { leadId: lecturer.id, title: "Đề tài", summary: "Tóm tắt" },
    });
    expect((await decide(admin, requestId, "APPROVE")).status).toBe(409);
    expect(await roleOf(lecturer.id)).toBe("STUDENT");

    const other = await login("STUDENT", SHARED_DOMAIN);
    await db.prisma.researchProject.create({
      data: { leadId: other.id, title: "Đề tài", summary: "Tóm tắt" },
    });
    expect((await send(other)).status).toBe(409);
    expect((await loadLecturerLinkState(db.prisma, other.id)).kind).toBe("student-work");
  });
});

describe("API-206, API-207: duyệt yêu cầu", () => {
  it("chỉ Quản trị viên đọc và duyệt được", async () => {
    const lecturer = await login("STUDENT", SHARED_DOMAIN);
    const requestId = await sentRequest(lecturer);
    const staff = await login("STAFF");
    for (const actor of [lecturer, staff]) {
      expect((await list(actor)).status).toBe(403);
      expect((await decide(actor, requestId, "APPROVE")).status).toBe(403);
    }
    expect(await roleOf(lecturer.id)).toBe("STUDENT");
  });

  it("duyệt thì đổi vai trò, ghi nhật ký; xử lý lần hai trả 409", async () => {
    const admin = await login("ADMIN");
    const lecturer = await login("STUDENT", SHARED_DOMAIN);
    const requestId = await sentRequest(lecturer);

    const page = (await (await list(admin)).json()) as { data: { id: string }[] };
    expect(page.data.map((item) => item.id)).toEqual([requestId]);

    const responses = await Promise.all([
      decide(admin, requestId, "APPROVE"),
      decide(admin, requestId, "APPROVE"),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await roleOf(lecturer.id)).toBe("STAFF");
    expect(
      await db.prisma.auditLog.findMany({
        where: { targetId: lecturer.id },
        select: { actorId: true, action: true, reason: true },
      }),
    ).toEqual([{ actorId: admin.id, action: "SYSTEM_ROLE_CHANGED", reason: "Đã đối chiếu" }]);
    expect(((await (await list(admin)).json()) as { data: unknown[] }).data).toEqual([]);
    expect(await noticesOf(lecturer.id)).toMatchObject([
      { type: "STAFF_ROLE_APPROVED", linkPath: "/lecturer" },
    ]);
  });

  it("từ chối giữ vai trò, trang liên kết hiện lý do và cho gửi lại", async () => {
    const admin = await login("ADMIN");
    const lecturer = await login("STUDENT", SHARED_DOMAIN);
    const requestId = await sentRequest(lecturer);
    expect((await decide(admin, requestId, "REJECT", "Không có trong danh sách")).status).toBe(200);
    expect(await roleOf(lecturer.id)).toBe("STUDENT");
    expect(await loadLecturerLinkState(db.prisma, lecturer.id)).toMatchObject({
      kind: "request",
      rejectedReason: "Không có trong danh sách",
    });
    const [notice] = await noticesOf(lecturer.id);
    expect(notice).toMatchObject({ type: "STAFF_ROLE_REJECTED", linkPath: "/lecturer/link" });
    expect(notice?.body).toContain("Không có trong danh sách");
    expect((await send(lecturer)).status).toBe(201);
  });

  it("đổi vai trò trực tiếp ở API-182 thì yêu cầu đang chờ được đóng", async () => {
    const admin = await login("ADMIN");
    const lecturer = await login("STUDENT", SHARED_DOMAIN);
    const requestId = await sentRequest(lecturer);
    const response = await apiRoute(
      updateSystemRoleEndpoint,
      createUpdateSystemRoleHandler(deps()),
    )(
      new Request(`${ORIGIN}/api/v1/admin/system-roles/${lecturer.id}`, {
        method: "PATCH",
        headers: admin.headers,
        body: JSON.stringify({ systemRole: "STAFF", reason: "Cấp trực tiếp" }),
      }),
      { params: Promise.resolve({ userId: lecturer.id }) },
    );
    expect(response.status).toBe(200);
    expect(
      await db.prisma.staffRoleRequest.findUniqueOrThrow({ where: { id: requestId } }),
    ).toMatchObject({ status: "APPROVED", decidedById: admin.id });
    expect(await noticesOf(lecturer.id)).toMatchObject([{ type: "STAFF_ROLE_APPROVED" }]);
  });
});
