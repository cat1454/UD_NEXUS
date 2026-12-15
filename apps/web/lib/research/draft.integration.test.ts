import { randomUUID } from "node:crypto";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/v1/research-projects/route";
import { PATCH } from "@/app/api/v1/research-projects/[id]/route";
import { lockAccount } from "@/lib/auth/account-lock";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

let db: IsolatedTestDatabase;
let factory: TestFactories;
vi.mock("@/lib/db", () => ({ getPrisma: () => db.prisma }));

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

function post(headers: HeadersInit, body: unknown = draft) {
  return POST(new Request(url, { method: "POST", headers, body: JSON.stringify(body) }));
}

function patch(headers: HeadersInit, id: string, body: unknown) {
  return PATCH(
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
    await expectError(await post(restricted), 403, "FORBIDDEN");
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
    const request = new Request(url + "/" + project.id, { method: "PATCH", headers });
    // Đọc body sau kiểm quyền là điểm đồng bộ xác định, không giả lập truy vấn hay khóa.
    let startSubmit!: () => void;
    const ready = new Promise<void>((resolve) => {
      startSubmit = resolve;
    });
    const submit = ready.then(() =>
      db.prisma.researchProject.update({ where, data: { status: "AWAITING_ADVISOR" } }),
    );
    request.text = async () => {
      startSubmit();
      await submit;
      return JSON.stringify({ title: "Ghi muộn" });
    };
    const [result] = await Promise.all([
      PATCH(request, { params: Promise.resolve(where) }),
      submit,
    ]);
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
  ] as const)("POST không tạo nếu tài khoản đổi %j sau kiểm quyền", async (data, code) => {
    const lead = await student();
    const request = new Request(url, { method: "POST", headers: await login(lead) });
    request.text = async () => {
      await db.prisma.user.update({ where: { id: lead.id }, data });
      return JSON.stringify(draft);
    };
    await expectError(await POST(request), 403, code);
    expect(await db.prisma.researchProject.count()).toBe(0);
  });

  it.each(["lock", "expire", "revoke"])(
    "PATCH không ghi khi phiên mất hiệu lực sau kiểm quyền (%s)",
    async (change) => {
      const { project, headers } = await projectFixture();
      const where = { id: project.id };
      const request = new Request(url + "/" + project.id, { method: "PATCH", headers });
      request.text = async () => {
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
      };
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
async function waitForBlockedBy(pid: number, count: number) {
  let waiters: { pid: number }[] = [];
  await expect
    .poll(
      async () => {
        waiters = await db.prisma.$queryRaw<{ pid: number }[]>`
      SELECT pid FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
        AND ${pid}::int = ANY(pg_blocking_pids(pid))`;
        return waiters.length;
      },
      { timeout: 3000 },
    )
    .toBe(count);
  return waiters[0]!.pid;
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
        await waitForBlockedBy(holder!.pid, 1);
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

  it("PATCH giữ khóa chủ nhiệm, phiên, GVHD và đơn vị trong lúc chờ ghi đề tài", async () => {
    const { project, headers } = await projectFixture();
    const advisor = await factory.user({ systemRole: "STAFF" });
    const unit = await factory.organizerUnit({ status: "APPROVED" });
    const selection = { advisorId: advisor.id, unitId: unit.id };
    const { pending, changes } = await db.prisma.$transaction(
      async (tx) => {
        const [holder] = await tx.$queryRaw<{ pid: number }[]>`
        SELECT pg_backend_pid() AS pid FROM research_projects
        WHERE id = ${project.id}::uuid FOR NO KEY UPDATE`;
        const pending = patch(headers, project.id, selection);
        const writer = await waitForBlockedBy(holder!.pid, 1);
        const changes = Promise.all([
          db.prisma.user.update({ where: { id: project.leadId }, data: { systemRole: "STAFF" } }),
          db.prisma.authSession.updateMany({
            where: { userId: project.leadId },
            data: { revokedAt: new Date(), revokedReason: "LOGOUT" },
          }),
          db.prisma.user.update({
            where: { id: advisor.id },
            data: { accountStatus: "SUSPENDED" },
          }),
          db.prisma.organizerUnit.update({ where: { id: unit.id }, data: { status: "PENDING" } }),
        ]);
        // Bốn lệnh UPDATE trên các dòng khác nhau đều phải chờ chính kết nối PATCH.
        await waitForBlockedBy(writer, 4);
        return { pending, changes };
      },
      { timeout: 10000 },
    );
    const [response] = await Promise.all([pending, changes]);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject(selection);
  });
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
        // Chỉ giao dịch đối chứng cố ý đảo thứ tự khóa. PATCH chờ trước để
        // PostgreSQL phát hiện vòng chờ và hủy chính giao dịch PATCH.
        const [holder] = await tx.$queryRaw<{ pid: number }[]>`
          SELECT pg_backend_pid() AS pid FROM research_projects
          WHERE id = ${project.id}::uuid FOR NO KEY UPDATE`;
        const pending = patch(headers, project.id, {
          title: "Không được ghi đè",
          advisorId: advisor.id,
          unitId: unit.id,
        });
        await waitForBlockedBy(holder!.pid, 1);
        if (cycles === 2) {
          // Vòng 1: PATCH giữ đơn vị, chờ đề tài. Sau rollback, lần thử
          // thứ hai giữ GVHD, chờ đơn vị đang bị giao dịch này khóa.
          await tx.organizerUnit.update({ where: { id: unit.id }, data: { status: "PENDING" } });
          await waitForBlockedBy(holder!.pid, 1);
        }
        await tx.user.update({ where: { id: advisor.id }, data: { accountStatus: "SUSPENDED" } });
        if (cycles === 1) {
          await tx.organizerUnit.update({ where: { id: unit.id }, data: { status: "PENDING" } });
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
        await waitForBlockedBy(holder!.pid, 1);
        // Đếm từ khi PostgreSQL thấy PATCH chờ khóa, không tính thời gian chuẩn bị.
        await new Promise((resolve) => setTimeout(resolve, 5_500));
        return { pending, submitted };
      },
      { timeout: 15_000 },
    );
    await expectError(await pending, 409, "CONFLICT");
    expect(await db.prisma.researchProject.findUnique({ where })).toEqual(submitted);
  });

  it("POST đọc lại quyền sau rollback khi đổi vai trò trong lúc chờ phiên", async () => {
    const lead = await student();
    const headers = await login(lead);
    const { pending } = await db.prisma.$transaction(
      async (tx) => {
        const [holder] = await tx.$queryRaw<{ pid: number }[]>`
        SELECT pg_backend_pid() AS pid FROM auth_sessions
        WHERE user_id = ${lead.id}::uuid FOR NO KEY UPDATE`;
        const pending = post(headers);
        const writer = await waitForBlockedBy(holder!.pid, 1);
        // UPDATE chỉ hoàn tất khi lần thử đầu đã nhả FOR SHARE trên users.
        const change = db.prisma.user
          .update({
            where: { id: lead.id },
            data: { systemRole: "STAFF" },
          })
          .then(() => undefined);
        await waitForBlockedBy(writer, 1);
        await change;
        return { pending };
      },
      { timeout: 15_000 },
    );
    await expectError(await pending, 403, "FORBIDDEN");
    expect(await db.prisma.researchProject.count()).toBe(0);
  });

  it("PATCH kiểm lại tham chiếu sau khi timeout nhả khóa đơn vị", async () => {
    const { project, headers } = await projectFixture();
    const unit = await factory.organizerUnit({ status: "APPROVED" });
    const { pending } = await db.prisma.$transaction(
      async (tx) => {
        const [holder] = await tx.$queryRaw<{ pid: number }[]>`
        SELECT pg_backend_pid() AS pid FROM research_projects
        WHERE id = ${project.id}::uuid FOR NO KEY UPDATE`;
        const pending = patch(headers, project.id, { unitId: unit.id });
        const writer = await waitForBlockedBy(holder!.pid, 1);
        const change = db.prisma.organizerUnit
          .update({
            where: { id: unit.id },
            data: { status: "PENDING" },
          })
          .then(() => undefined);
        await waitForBlockedBy(writer, 1);
        await change;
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
        const pending = post(headers);
        await waitForBlockedBy(holder!.pid, 1);
        await new Promise((resolve) => setTimeout(resolve, 4_000));
        await waitForBlockedBy(holder!.pid, 1);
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
        const response = await patch(headers, project.id, { title: "Không được lưu" });
        await expectError(response, 503, "SERVICE_NOT_READY");
      },
      { timeout: 15_000 },
    );
    expect(await db.prisma.researchProject.findUnique({ where: { id: project.id } })).toEqual(
      project,
    );
  });
});
