import { randomUUID } from "node:crypto";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { lockAccount } from "@/lib/auth/account-lock";
import {
  CSRF_HEADER,
  SESSION_COOKIE,
  createSession,
  deriveCsrfToken,
  findActiveSession,
  touchSession,
} from "@/lib/auth/session";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

import { defaultResearchDeps } from "./deps";
import { createDraftRoute, updateDraftRoute } from "./handlers";

let db: IsolatedTestDatabase;
let factory: TestFactories;
const deps = { ...defaultResearchDeps, prisma: () => db.prisma };
const POST = createDraftRoute(deps);
const PATCH = updateDraftRoute(deps);
const shortWait = { ...deps, lockTimeoutMs: 900 };

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t153");
  factory = createTestFactories(db.prisma);
});
beforeEach(async () => {
  await db.reset();
});
afterAll(async () => {
  await db?.drop();
});

const url = "http://localhost/api/v1/research-projects";
const draft = { title: "Nước sạch", summary: "Lọc nước" };

async function login(user: { id: string; systemRole: string }) {
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t153",
    now: new Date(),
  });
  return { cookie: SESSION_COOKIE + "=" + token, [CSRF_HEADER]: deriveCsrfToken(token) };
}

async function student() {
  const university = await factory.university();
  return factory.user({ universityId: university.id, studentCode: "102210001" });
}

// Chỉ thay đổi dữ liệu khi route bắt đầu đọc thân, sau bước kiểm quyền.
// highWaterMark = 0 ngăn stream kéo dữ liệu sớm ngay khi tạo Request.
function requestOnRead(
  path: string,
  method: "POST" | "PATCH",
  headers: HeadersInit,
  read: () => Promise<string>,
) {
  const init: RequestInit & { duplex: "half" } = {
    method,
    headers,
    duplex: "half",
    body: new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          controller.enqueue(new TextEncoder().encode(await read()));
          controller.close();
        },
      },
      { highWaterMark: 0 },
    ),
  };
  return new Request(path, init);
}

function post(headers: HeadersInit, body: unknown = draft, route = POST) {
  return route(new Request(url, { method: "POST", headers, body: JSON.stringify(body) }));
}

function patch(headers: HeadersInit, id: string, body: unknown, route = PATCH) {
  return route(
    new Request(url + "/" + id, { method: "PATCH", headers, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) },
  );
}

async function expectError(response: Response, status: number, errorCode: string) {
  expect(response.status).toBe(status);
  const body = (await response.json()) as { hint: string };
  expect(body.hint).toMatch(/\S/);
  expect(body).toMatchObject({
    statusCode: status,
    errorCode,
    correlationId: response.headers.get("x-correlation-id"),
  });
}

async function projectFixture() {
  const lead = await student();
  const advisor = await factory.user({ systemRole: "STAFF" });
  const unit = await factory.organizerUnit({ status: "APPROVED" });
  const project = await db.prisma.researchProject.create({
    data: {
      ...draft,
      leadId: lead.id,
      advisorId: advisor.id,
      unitId: unit.id,
      question: "Vì sao?",
      objective: "Đo hiệu quả",
      method: "Thí nghiệm",
    },
  });
  return { project, headers: await login(lead), advisor };
}

describe("API-135 · QT13", () => {
  it("NCKH-TC-01 kiểm vai trò trước định danh và không ghi khi thiếu quyền", async () => {
    const university = await factory.university();
    for (const systemRole of ["STAFF", "ADMIN"]) {
      const user = await factory.user({
        systemRole,
        universityId: university.id,
        verificationStatus: "DOMAIN_VERIFIED",
      });
      await expectError(await post(await login(user)), 403, "FORBIDDEN");
    }
    await expectError(
      await post(await login(await factory.user({ systemRole: "STAFF" })), {}),
      403,
      "FORBIDDEN",
    );
    await expectError(
      await post(await login(await factory.user())),
      403,
      "STUDENT_IDENTITY_REQUIRED",
    );
    expect(await db.prisma.researchProject.count()).toBe(0);
  });

  it("kiểm phiên, tài khoản rồi CSRF trước dữ liệu", async () => {
    await expectError(await post({}, {}), 401, "UNAUTHENTICATED");
    const suspended = await login(await factory.user({ accountStatus: "SUSPENDED" }));
    await expectError(await post({ cookie: suspended.cookie }, {}), 403, "ACCOUNT_SUSPENDED");
    const restricted = await login(await factory.user({ accountStatus: "ANON_RESTRICTED" }));
    await expectError(await post(restricted), 403, "ANON_RESTRICTED");
    const { cookie } = await login(await student());
    await expectError(await post({ cookie }, {}), 403, "CSRF_INVALID");
    await expectError(await patch({ cookie }, randomUUID(), {}), 403, "CSRF_INVALID");
  });

  it("tạo đúng một DRAFT với chủ nhiệm lấy từ phiên rồi lưu và xóa từng trường", async () => {
    const lead = await student();
    const headers = await login(lead);
    await expectError(await post(headers, { ...draft, title: " " }), 400, "VALIDATION_ERROR");
    const response = await post(headers, { ...draft, title: "  Nước sạch  " });
    expect(response.status).toBe(201);
    const created = (await response.json()) as { id: string };
    const { id } = created;
    expect(created).toEqual({ id, status: "DRAFT" });
    expect(await db.prisma.researchProject.findMany()).toMatchObject([
      {
        ...draft,
        id,
        leadId: lead.id,
        status: "DRAFT",
        advisorId: null,
        unitId: null,
        question: null,
      },
    ]);

    const advisor = await factory.user({ systemRole: "STAFF" });
    const unit = await factory.organizerUnit({ status: "APPROVED" });
    const changes = {
      summary: "Mới",
      question: "Câu hỏi",
      objective: "Mục tiêu",
      method: "Thực nghiệm",
      advisorId: advisor.id,
      unitId: unit.id,
    };
    const saved = await patch(headers, id, changes);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      ...draft,
      ...changes,
      id,
      status: "DRAFT",
      leadId: lead.id,
    });
    const clear = { question: null, objective: null, method: null, advisorId: null, unitId: null };
    expect((await patch(headers, id, clear)).status).toBe(200);
    expect(await db.prisma.researchProject.findUnique({ where: { id } })).toMatchObject({
      ...draft,
      ...changes,
      ...clear,
    });
  });
});

describe("API-136 · QT13", () => {
  it("404 cho người ngoài, cộng sự và GVHD ngay cả khi JSON hỏng", async () => {
    const { project, advisor, headers } = await projectFixture();
    const member = await student();
    await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: member.id, status: "ACCEPTED" },
    });
    for (const user of [await student(), member, advisor]) {
      const request = new Request(url + "/" + project.id, {
        method: "PATCH",
        headers: await login(user),
        body: "{",
      });
      await expectError(
        await PATCH(request, { params: Promise.resolve({ id: project.id }) }),
        404,
        "NOT_FOUND",
      );
      expect(request.bodyUsed).toBe(false);
    }
    await expectError(await patch(headers, randomUUID(), { title: "" }), 404, "NOT_FOUND");
    await expectError(await patch(headers, "abc", draft), 400, "VALIDATION_ERROR");
  });

  it("báo lỗi theo trường khi chọn sai GVHD và đơn vị, không ghi một phần", async () => {
    const { project, headers } = await projectFixture();
    const response = await patch(headers, project.id, {
      title: "Khác",
      advisorId: project.leadId,
      unitId: randomUUID(),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      errorCode: "VALIDATION_ERROR",
      details: { fields: [{ field: "advisorId" }, { field: "unitId" }] },
    });
    expect(await db.prisma.researchProject.findUnique({ where: { id: project.id } })).toEqual(
      project,
    );
  });

  it("NCKH-TC-03 kiểm dữ liệu trước trạng thái, chặn sửa mọi trạng thái đã gửi và cho sửa khi trả về DRAFT", async () => {
    const { project, headers } = await projectFixture();
    const where = { id: project.id };
    for (const status of [
      "AWAITING_ADVISOR",
      "AWAITING_UNIT",
      "ACTIVE",
      "AWAITING_ACCEPTANCE",
      "CLOSED",
    ]) {
      const submitted = await db.prisma.researchProject.update({ where, data: { status } });
      await expectError(await patch(headers, project.id, { title: "" }), 400, "VALIDATION_ERROR");
      await expectError(await patch(headers, project.id, { title: "Khác" }), 409, "CONFLICT");
      expect(await db.prisma.researchProject.findUnique({ where })).toEqual(submitted);
    }
    await db.prisma.researchProject.update({ where, data: { status: "DRAFT" } });
    expect((await patch(headers, project.id, { title: "Sửa lại" })).status).toBe(200);
  });

  it("không ghi đè khi đề tài được gửi giữa lúc kiểm quyền và ghi PATCH", async () => {
    const { project, headers } = await projectFixture();
    const where = { id: project.id };
    const request = requestOnRead(url + "/" + project.id, "PATCH", headers, async () => {
      await db.prisma.researchProject.update({ where, data: { status: "AWAITING_ADVISOR" } });
      return JSON.stringify({ title: "Ghi muộn" });
    });
    const result = await PATCH(request, { params: Promise.resolve(where) });
    await expectError(result, 409, "CONFLICT");
    expect(await db.prisma.researchProject.findUnique({ where })).toMatchObject({
      ...draft,
      status: "AWAITING_ADVISOR",
    });
  });
});

describe("QT13 · kiểm quyền tại lần ghi", () => {
  it.each([
    [{ systemRole: "STAFF" }, "FORBIDDEN"],
    [{ studentCode: null }, "STUDENT_IDENTITY_REQUIRED"],
    [{ accountStatus: "SUSPENDED" }, "ACCOUNT_SUSPENDED"],
    [{ accountStatus: "ANON_RESTRICTED" }, "ANON_RESTRICTED"],
  ] as const)("POST không tạo nếu tài khoản đổi %j sau kiểm quyền", async (data, code) => {
    const lead = await student();
    const request = requestOnRead(url, "POST", await login(lead), async () => {
      await db.prisma.user.update({ where: { id: lead.id }, data });
      return JSON.stringify(draft);
    });
    await expectError(await POST(request), 403, code);
    expect(await db.prisma.researchProject.count()).toBe(0);
  });

  it.each(["lock", "expire", "revoke"])(
    "PATCH không ghi khi phiên mất hiệu lực sau kiểm quyền (%s)",
    async (change) => {
      const { project, headers } = await projectFixture();
      const where = { id: project.id };
      const request = requestOnRead(url + "/" + project.id, "PATCH", headers, async () => {
        if (change === "lock") {
          const result = await lockAccount(db.prisma, project.leadId, new Date());
          expect(result.revokedSessions).toBe(1);
        } else {
          await db.prisma.authSession.updateMany({
            where: { userId: project.leadId },
            data:
              change === "expire"
                ? { expiresAt: new Date(0) }
                : { revokedAt: new Date(), revokedReason: "LOGOUT" },
          });
        }
        return JSON.stringify({ title: "Ghi muộn" });
      });
      await expectError(
        await PATCH(request, { params: Promise.resolve(where) }),
        401,
        "UNAUTHENTICATED",
      );
      expect(await db.prisma.researchProject.findUnique({ where })).toEqual(project);
    },
  );
});

// Đọc từ kết nối khác để không tái sử dụng snapshot thống kê của giao dịch giữ khóa.
async function waitForBlockedBy(pid: number, previous = "") {
  let start = "";
  await expect
    .poll(
      async () => {
        const [waiter] = await db.prisma.$queryRaw<{ start: string }[]>`
      SELECT xact_start::text AS start FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
        AND ${pid}::int = ANY(pg_blocking_pids(pid))`;
        start = waiter?.start ?? "";
        return start !== "" && start !== previous;
      },
      { timeout: 3500, interval: 30 },
    )
    .toBe(true);
  return start;
}

// Một kết nối có thể được pool cấp lại. xact_start phải đổi sau rollback.
async function waitForRetry(pid: number) {
  const first = await waitForBlockedBy(pid);
  await waitForBlockedBy(pid, first);
}

describe("Tham chiếu khi PATCH đồng thời", () => {
  it.each(["advisorId", "unitId"] as const)(
    "chờ giao dịch đổi %s rồi từ chối tham chiếu không hợp lệ",
    async (field) => {
      const { project, headers } = await projectFixture();
      const advisor = await factory.user({ systemRole: "STAFF" });
      const unit = await factory.organizerUnit({ status: "APPROVED" });
      const { pending } = await db.prisma.$transaction(async (tx) => {
        if (field === "advisorId") {
          await tx.user.update({ where: { id: advisor.id }, data: { accountStatus: "SUSPENDED" } });
        } else {
          await tx.organizerUnit.update({ where: { id: unit.id }, data: { status: "PENDING" } });
        }
        const [holder] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        // Truy vấn thường vẫn thấy bản cũ. Chỉ commit khi PATCH đã chờ khóa thật.
        const pending = patch(headers, project.id, {
          title: "Khác",
          advisorId: advisor.id,
          unitId: unit.id,
        });
        await waitForBlockedBy(holder!.pid);
        return { pending };
      });
      const response = await pending;
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        errorCode: "VALIDATION_ERROR",
        details: { fields: [{ field }] },
      });
      expect(await db.prisma.researchProject.findUnique({ where: { id: project.id } })).toEqual(
        project,
      );
    },
  );

  it.each(["role", "revoke", "references", "touch"] as const)(
    "khi chờ đề tài, PATCH không chặn cập nhật %s và kiểm lại trước khi ghi",
    async (change) => {
      const { project, headers } = await projectFixture();
      const advisor = await factory.user({ systemRole: "STAFF" });
      const unit = await factory.organizerUnit({ status: "APPROVED" });
      const { pending } = await db.prisma.$transaction(async (tx) => {
        const [holder] = await tx.$queryRaw<{ pid: number }[]>`
          SELECT pg_backend_pid() AS pid FROM research_projects
          WHERE id = ${project.id}::uuid FOR NO KEY UPDATE`;
        const pending = patch(headers, project.id, { advisorId: advisor.id, unitId: unit.id });
        const first = await waitForBlockedBy(holder!.pid);
        // Các thay đổi phải hoàn tất ngay khi PATCH còn đang chờ, không nhờ lock_timeout.
        await tx.$executeRaw`SET LOCAL lock_timeout = '500ms'`;
        if (change === "role") {
          await tx.user.update({ where: { id: project.leadId }, data: { systemRole: "STAFF" } });
        } else if (change === "references") {
          await tx.user.update({ where: { id: advisor.id }, data: { accountStatus: "SUSPENDED" } });
          await tx.organizerUnit.update({ where: { id: unit.id }, data: { status: "PENDING" } });
        } else if (change === "touch") {
          const token = headers.cookie.slice(SESSION_COOKIE.length + 1);
          const session = await findActiveSession(db.prisma, token, new Date());
          const now = new Date(session!.lastSeenAt.getTime() + 61_000);
          const renewed = await touchSession(db.prisma, session!, now);
          expect(renewed?.lastSeenAt).toEqual(now);
          expect(await waitForBlockedBy(holder!.pid)).toBe(first);
        } else {
          await tx.authSession.updateMany({
            where: { userId: project.leadId },
            data: { revokedAt: new Date(), revokedReason: "LOGOUT" },
          });
        }
        return { pending };
      });
      const response = await pending;
      if (change === "touch") {
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ advisorId: advisor.id, unitId: unit.id });
        return;
      }
      if (change === "role") await expectError(response, 404, "NOT_FOUND");
      if (change === "revoke") await expectError(response, 401, "UNAUTHENTICATED");
      if (change === "references") {
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
          errorCode: "VALIDATION_ERROR",
          details: { fields: [{ field: "advisorId" }, { field: "unitId" }] },
        });
      }
      expect(await db.prisma.researchProject.findUnique({ where: { id: project.id } })).toEqual(
        project,
      );
    },
  );
});

describe("Văn bản chứa NUL", () => {
  it("POST trả 400 kèm đúng trường và không tạo hồ sơ", async () => {
    const response = await post(await login(await student()), { ...draft, summary: "A\u0000B" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      errorCode: "VALIDATION_ERROR",
      details: { fields: [{ location: "body", field: "summary" }] },
    });
    expect(await db.prisma.researchProject.count()).toBe(0);
  });

  it("PATCH trả 400 cho từng trường chứa NUL, không ghi một phần", async () => {
    const { project, headers } = await projectFixture();
    const response = await patch(headers, project.id, {
      title: "A\u0000B",
      summary: "Mới",
      question: "\u0000",
      objective: "O\u0000",
      method: "\u0000M",
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      errorCode: "VALIDATION_ERROR",
      details: {
        fields: ["title", "question", "objective", "method"].map((field) => ({
          field,
          location: "body",
        })),
      },
    });
    expect(await db.prisma.researchProject.findUnique({ where: { id: project.id } })).toEqual(
      project,
    );
  });
});

async function deadlockCount() {
  const [stats] = await db.prisma.$queryRaw<{ count: number }[]>`
    SELECT deadlocks::int AS count FROM pg_stat_database WHERE datname = current_database()`;
  return stats!.count;
}

describe("P2-03 · deadlock PostgreSQL (40P01)", () => {
  it.each([1, 2])("PATCH gặp %i deadlock, không ghi một phần", async (cycles) => {
    const { project, headers } = await projectFixture();
    const advisor = await factory.user({ systemRole: "STAFF" });
    const unit = await factory.organizerUnit({ status: "APPROVED" });
    const before = await deadlockCount();
    const { pending } = await db.prisma.$transaction(
      async (tx) => {
        // PATCH giữ đề tài và GVHD, chờ đơn vị. Đổi GVHD từ giao dịch
        // đang giữ đơn vị để PostgreSQL phát hiện vòng chờ thật.
        await tx.organizerUnit.update({ where: { id: unit.id }, data: { status: "PENDING" } });
        const [holder] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        const pending = patch(headers, project.id, {
          title: "Không được ghi đè",
          advisorId: advisor.id,
          unitId: unit.id,
        });
        const first = await waitForBlockedBy(holder!.pid);
        await tx.user.update({ where: { id: advisor.id }, data: { accountStatus: "SUSPENDED" } });
        if (cycles === 2) {
          // Lần thử sau giữ đề tài, chờ GVHD. Khóa ngược đề tài để tạo vòng thứ hai.
          await waitForBlockedBy(holder!.pid, first);
          await tx.$queryRaw`SELECT id FROM research_projects WHERE id = ${project.id}::uuid FOR NO KEY UPDATE`;
        }
        return { pending };
      },
      { timeout: 15_000 },
    );
    const response = await pending;
    await expect.poll(deadlockCount, { timeout: 5000 }).toBeGreaterThanOrEqual(before + cycles);
    if (cycles === 1) {
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        errorCode: "VALIDATION_ERROR",
        details: { fields: [{ field: "advisorId" }, { field: "unitId" }] },
      });
    } else {
      await expectError(response, 503, "SERVICE_NOT_READY");
    }
    expect(await db.prisma.researchProject.findUnique({ where: { id: project.id } })).toEqual(
      project,
    );
  });
});

describe("P2-03 · chờ khóa lâu hơn timeout mặc định của Prisma", () => {
  it("PATCH chờ gửi 5,5 giây trả 409 và giữ nguyên toàn bộ hồ sơ đã gửi", async () => {
    const { project, headers } = await projectFixture();
    const where = { id: project.id };
    const { pending, submitted } = await db.prisma.$transaction(
      async (tx) => {
        const submitted = await tx.researchProject.update({
          where,
          data: { status: "AWAITING_ADVISOR" },
        });
        const [holder] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        const pending = patch(headers, project.id, { title: "Không được ghi đè" });
        await waitForBlockedBy(holder!.pid);
        // Đếm từ khi PostgreSQL thấy PATCH chờ khóa, không tính thời gian chuẩn bị.
        await new Promise((resolve) => setTimeout(resolve, 5_500));
        return { pending, submitted };
      },
      { timeout: 15_000 },
    );
    await expectError(await pending, 409, "CONFLICT");
    expect(await db.prisma.researchProject.findUnique({ where })).toEqual(submitted);
  });

  it("POST đọc lại quyền sau rollback khi đổi vai trò trong lúc chờ khóa danh tính", async () => {
    const lead = await student();
    const headers = await login(lead);
    const { pending } = await db.prisma.$transaction(
      async (tx) => {
        await lockUserIdentityForUpdate(tx, lead.id);
        const [holder] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        const pending = post(headers, draft, createDraftRoute(shortWait));
        await waitForRetry(holder!.pid);
        await tx.user.update({ where: { id: lead.id }, data: { systemRole: "STAFF" } });
        return { pending };
      },
      { timeout: 15_000 },
    );
    await expectError(await pending, 403, "FORBIDDEN");
    expect(await db.prisma.researchProject.count()).toBe(0);
  });

  it("PATCH kiểm lại tham chiếu khi đơn vị đổi trạng thái trong lúc retry", async () => {
    const { project, headers } = await projectFixture();
    const unit = await factory.organizerUnit({ status: "APPROVED" });
    const { pending } = await db.prisma.$transaction(
      async (tx) => {
        const [holder] = await tx.$queryRaw<{ pid: number }[]>`
        SELECT pg_backend_pid() AS pid FROM research_projects
        WHERE id = ${project.id}::uuid FOR NO KEY UPDATE`;
        const pending = patch(
          headers,
          project.id,
          { unitId: unit.id },
          updateDraftRoute(shortWait),
        );
        await waitForRetry(holder!.pid);
        await tx.organizerUnit.update({ where: { id: unit.id }, data: { status: "PENDING" } });
        return { pending };
      },
      { timeout: 15_000 },
    );
    const response = await pending;
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      errorCode: "VALIDATION_ERROR",
      details: { fields: [{ field: "unitId" }] },
    });
    expect(await db.prisma.researchProject.findUnique({ where: { id: project.id } })).toEqual(
      project,
    );
  });

  it("POST chỉ tạo một bản nháp khi lần thử sau lấy được khóa", async () => {
    const lead = await student();
    const headers = await login(lead);
    const { pending } = await db.prisma.$transaction(
      async (tx) => {
        const [holder] = await tx.$queryRaw<{ pid: number }[]>`
        SELECT pg_backend_pid() AS pid FROM users WHERE id = ${lead.id}::uuid FOR UPDATE`;
        const pending = post(headers, draft, createDraftRoute(shortWait));
        await waitForRetry(holder!.pid);
        return { pending };
      },
      { timeout: 15_000 },
    );
    expect((await pending).status).toBe(201);
    expect(await db.prisma.researchProject.count({ where: { leadId: lead.id } })).toBe(1);
  });

  it("PATCH hết lượt chờ trả 503, không suy đoán trạng thái hoặc ghi đè", async () => {
    const { project, headers } = await projectFixture();
    await db.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM research_projects WHERE id = ${project.id}::uuid FOR NO KEY UPDATE`;
        const response = await patch(
          headers,
          project.id,
          { title: "Không được lưu" },
          updateDraftRoute(shortWait),
        );
        await expectError(response, 503, "SERVICE_NOT_READY");
      },
      { timeout: 15_000 },
    );
    expect(await db.prisma.researchProject.findUnique({ where: { id: project.id } })).toEqual(
      project,
    );
  });
});

describe("QT13 · trạng thái tài khoản và phản hồi", () => {
  it.each([-1, 0, 1, null])("chủ nhiệm và GVHD có hạn chế lệch %s ms", async (offset) => {
    const { project, headers, advisor } = await projectFixture();
    const now = new Date();
    const fixed = { ...deps, now: () => now };
    const data = {
      accountStatus: "ANON_RESTRICTED",
      anonRestrictedUntil: offset === null ? null : new Date(now.getTime() + offset),
    };
    const blocked = offset === null || offset > 0;
    await db.prisma.user.update({ where: { id: advisor.id }, data });
    const choice = { advisorId: advisor.id, title: "Đã sửa" };
    const result = await patch(headers, project.id, choice, updateDraftRoute(fixed));
    if (blocked) {
      expect(result.status).toBe(400);
      expect(await result.json()).toMatchObject({
        errorCode: "VALIDATION_ERROR",
        details: { fields: [{ field: "advisorId" }] },
      });
    } else {
      expect(result.status).toBe(200);
      expect(Object.keys((await result.json()) as object).sort()).toEqual(
        [
          "id",
          "title",
          "summary",
          "question",
          "objective",
          "method",
          "advisorId",
          "unitId",
          "leadId",
          "status",
          "createdAt",
          "updatedAt",
        ].sort(),
      );
    }
    await db.prisma.user.update({ where: { id: project.leadId }, data });
    const created = await post(headers, draft, createDraftRoute(fixed));
    const updated = await patch(headers, project.id, choice, updateDraftRoute(fixed));
    if (blocked) {
      await expectError(created, 403, "ANON_RESTRICTED");
      await expectError(updated, 403, "ANON_RESTRICTED");
      expect(await db.prisma.researchProject.findMany()).toEqual([project]);
    } else {
      expect(created.status).toBe(201);
      expect(updated.status).toBe(200);
    }
  });

  it("PATCH rỗng hoặc quá dài không đổi updatedAt, POST quá dài không tạo hồ sơ", async () => {
    const { project, headers } = await projectFixture();
    const invalid = { title: "a".repeat(256), summary: "b".repeat(10_001) };
    await expectError(await patch(headers, project.id, {}), 400, "VALIDATION_ERROR");
    const created = await post(headers, invalid);
    expect(created.status).toBe(400);
    expect(await created.json()).toMatchObject({
      errorCode: "VALIDATION_ERROR",
      details: { fields: [{ field: "title" }, { field: "summary" }] },
    });
    const updated = await patch(headers, project.id, {
      ...invalid,
      question: invalid.summary,
      objective: invalid.summary,
      method: invalid.summary,
    });
    expect(updated.status).toBe(400);
    expect(await updated.json()).toMatchObject({
      errorCode: "VALIDATION_ERROR",
      details: {
        fields: ["title", "summary", "question", "objective", "method"].map((field) => ({ field })),
      },
    });
    expect(await db.prisma.researchProject.findMany()).toEqual([project]);
  });

  it("POST rollback nếu phiên hết hạn giữa kiểm quyền và commit", async () => {
    const lead = await student();
    const headers = await login(lead);
    const { expiresAt } = await db.prisma.authSession.findFirstOrThrow({
      where: { userId: lead.id },
    });
    const valid = new Date();
    // Phiên hợp lệ ở guard và ngay trước INSERT, hết hạn tại lần kiểm cuối.
    const now = vi
      .fn(() => expiresAt)
      .mockReturnValueOnce(valid)
      .mockReturnValueOnce(valid);
    await expectError(
      await post(headers, draft, createDraftRoute({ ...deps, now })),
      401,
      "UNAUTHENTICATED",
    );
    expect(await db.prisma.researchProject.count()).toBe(0);
  });

  it("P2028 trả 503 và không tự phát lại POST", async () => {
    const headers = await login(await student());
    const busy = Object.assign(new Error("Transaction timed out"), { code: "P2028" });
    const transaction = vi.spyOn(db.prisma, "$transaction").mockRejectedValueOnce(busy);
    try {
      await expectError(await post(headers), 503, "SERVICE_NOT_READY");
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(await db.prisma.researchProject.count()).toBe(0);
    } finally {
      transaction.mockRestore();
    }
  });
});
