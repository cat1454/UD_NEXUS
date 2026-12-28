// Ma trận quyền của API Ban Tổ Chức theo từng cuộc thi (N14, T-436), chạy đúng các route của Next.
// Cộng tác viên cuộc thi A không thấy cuộc thi B cùng đơn vị (404); việc của Chủ trì trả 403.
// Cần DATABASE_URL.
import { SAFE_PDF } from "@/lib/uploads/pdf-fixtures";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

const state: { prisma?: unknown } = vi.hoisted(() => ({}));
vi.mock("@/lib/db", () => ({ getPrisma: () => state.prisma }));

const HOUR_MS = 60 * 60 * 1000;
const PDF = new File([new TextEncoder().encode(SAFE_PDF)], "a.pdf", {
  type: "application/pdf",
});

type Handler = (
  request: Request,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;
type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

interface Target {
  readonly competitionId: string;
  readonly roundId: string;
  readonly submissionId: string;
  readonly userId: string;
}

interface RouteCase {
  readonly name: string;
  readonly method: Method;
  readonly load: () => Promise<unknown>;
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

const MANAGE_ROUTES: readonly RouteCase[] = [
  {
    name: "xem cấu hình",
    method: "GET",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/route"),
  },
  {
    name: "sửa cuộc thi",
    method: "PATCH",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/route"),
    body: { title: "Tên không được lưu" },
  },
  {
    name: "tải tệp thể lệ",
    method: "PUT",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/rules-file/route"),
    body: PDF,
  },
  {
    name: "gỡ ảnh bìa",
    method: "DELETE",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/banner/route"),
  },
  {
    name: "đổi giao diện",
    method: "PUT",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/appearance/route"),
    body: { themeColor: null, prizeEmblem: "NONE" },
  },
  {
    name: "theo dõi đội",
    method: "GET",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/teams/route"),
  },
  {
    name: "gửi nhắc hạn",
    method: "POST",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/reminders/route"),
    body: { group: "DRAFT_NOT_SUBMITTED" },
    headers: { "idempotency-key": "018f0000-0000-7000-8000-0000000000aa" },
  },
  {
    name: "thống kê cuộc thi",
    method: "GET",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/stats/route"),
  },
  {
    name: "mời giám khảo",
    method: "POST",
    load: () =>
      import("@/app/api/v1/organizer/competitions/[competitionId]/judge-invitations/route"),
    body: { emails: ["judge1@example.test", "judge2@example.test"] },
  },
  {
    name: "mời cố vấn",
    method: "POST",
    load: () =>
      import("@/app/api/v1/organizer/competitions/[competitionId]/mentor-invitations/route"),
    body: { emails: ["mentor@example.test"] },
  },
  {
    name: "xem cố vấn",
    method: "GET",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/mentors/route"),
  },
  {
    name: "mở phiên thử",
    method: "POST",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/drop-sessions/route"),
    body: { isTrial: true, startsInSeconds: 60, prompt: "Đề thử" },
  },
  {
    name: "xem sinh viên chưa xác minh",
    method: "GET",
    load: () =>
      import("@/app/api/v1/organizer/competitions/[competitionId]/unverified-students/route"),
  },
  {
    name: "đổi trạng thái vòng",
    method: "PATCH",
    load: () => import("@/app/api/v1/organizer/rounds/[roundId]/status/route"),
    body: { status: "OPEN" },
  },
  {
    name: "gia hạn vòng",
    method: "POST",
    load: () => import("@/app/api/v1/organizer/rounds/[roundId]/extensions/route"),
    body: { reason: "Mất điện diện rộng ở khu ký túc xá" },
  },
  {
    name: "cấu hình cố vấn của vòng",
    method: "PATCH",
    load: () => import("@/app/api/v1/organizer/rounds/[roundId]/mentoring/route"),
    body: { enabled: true, maxSessionsPerTeam: 1 },
  },
];

/** Đơn vị cấp trên chỉ xem (T-432); mọi route còn lại phải bị chặn. */
const READ_FOR_ANCESTOR = new Set(["xem cấu hình", "thống kê cuộc thi"]);

const LEAD_ROUTES: readonly RouteCase[] = [
  {
    name: "phát hành",
    method: "POST",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/publish/route"),
  },
  {
    name: "lưu trữ",
    method: "POST",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/archive/route"),
  },
  {
    name: "xóa bản nháp",
    method: "DELETE",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/route"),
  },
  {
    name: "xóa vòng",
    method: "DELETE",
    load: () => import("@/app/api/v1/organizer/rounds/[roundId]/route"),
  },
];

let db: TestDatabase;
let prisma: PrismaClient;
let assigned: Target;
let sibling: Target;
let unitId: string;
let headers: Record<string, string>;

beforeAll(async () => {
  db = await createTestDatabase("it_organizer_routes");
  prisma = db.prisma;
  state.prisma = prisma;
  const factories = createTestFactories(prisma);
  const unit = await factories.organizerUnit({ status: "APPROVED" });
  unitId = unit.id;
  const collaborator = await factories.user({ systemRole: "STUDENT" });
  await prisma.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: collaborator.id, role: "COLLABORATOR" },
  });
  const createTarget = async (): Promise<Target> => {
    const competition = await factories.competition({ organizerUnitId: unit.id, status: "DRAFT" });
    const round = await prisma.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng 1",
        opensAt: new Date(Date.now() - HOUR_MS),
        submissionDeadline: new Date(Date.now() + HOUR_MS),
      },
    });
    return {
      competitionId: competition.id,
      roundId: round.id,
      submissionId: round.id,
      userId: collaborator.id,
    };
  };
  assigned = await createTarget();
  sibling = await createTarget();
  await prisma.competitionOrganizer.create({
    data: { competitionId: assigned.competitionId, userId: collaborator.id, role: "COLLABORATOR" },
  });
  const now = new Date();
  const { token } = await createSession(prisma, {
    userId: collaborator.id,
    systemRole: collaborator.systemRole,
    userAgent: "vitest",
    now,
  });
  await prisma.consentRecord.create({
    data: {
      userId: collaborator.id,
      purpose: "CORE_PROCESSING",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    },
  });
  headers = { cookie: `${SESSION_COOKIE}=${token}`, [CSRF_HEADER]: deriveCsrfToken(token) };
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

function encodeBody(body: unknown): { body?: BodyInit; headers?: Record<string, string> } {
  if (body === undefined) return {};
  if (body instanceof File) {
    const form = new FormData();
    form.set("file", body);
    return { body: form };
  }
  return { body: JSON.stringify(body), headers: { "content-type": "application/json" } };
}

async function call(
  route: RouteCase,
  target: Target,
  query = "",
): Promise<{ status: number; body: unknown }> {
  const handler = ((await route.load()) as Record<string, Handler>)[route.method];
  if (handler === undefined) throw new Error(`Route không có ${route.method}`);
  const encoded = encodeBody(route.body);
  const response = await handler(
    new Request(`http://localhost/api/v1/organizer${query}`, {
      method: route.method,
      headers: { ...headers, ...encoded.headers, ...route.headers },
      body: encoded.body,
    }),
    { params: Promise.resolve({ ...target }) },
  );
  const text = await response.text();
  return { status: response.status, body: text === "" ? null : (JSON.parse(text) as unknown) };
}

describe("Cộng tác viên của cuộc thi A", () => {
  it.each([...MANAGE_ROUTES, ...LEAD_ROUTES])(
    "$name ở cuộc thi B cùng đơn vị nhận 404",
    async (route) => {
      const result = await call(route, sibling);
      expect(result).toMatchObject({ status: 404, body: { errorCode: "NOT_FOUND" } });
    },
  );

  it.each(LEAD_ROUTES)("$name ở cuộc thi A nhận 403", async (route) => {
    const result = await call(route, assigned);
    expect(result).toMatchObject({ status: 403, body: { errorCode: "FORBIDDEN" } });
  });

  it.each(MANAGE_ROUTES)("$name ở cuộc thi A qua được lớp kiểm quyền", async (route) => {
    const result = await call(route, assigned);
    // 400 cũng không đạt: khi đó request bị chặn trước lớp kiểm quyền nên test không chứng minh gì.
    expect([400, 401, 403, 404]).not.toContain(result.status);
  });

  it("danh sách cuộc thi chỉ trả cuộc thi được giao; Chủ trì đơn vị thấy tất cả", async () => {
    const list = async () => {
      const { GET } = (await import("@/app/api/v1/organizer/competitions/route")) as unknown as {
        GET: Handler;
      };
      const response = await GET(
        new Request(`http://localhost/api/v1/organizer/competitions?unitId=${unitId}`, { headers }),
        { params: Promise.resolve({}) },
      );
      const body = (await response.json()) as { data?: { id: string }[] };
      return { status: response.status, ids: body.data?.map((item) => item.id).sort() };
    };
    const where = { organizerUnitId: unitId, userId: assigned.userId };
    expect(await list()).toEqual({ status: 200, ids: [assigned.competitionId] });

    await prisma.organizerMember.updateMany({ where, data: { role: "LEAD" } });
    expect(await list()).toEqual({
      status: 200,
      ids: [assigned.competitionId, sibling.competitionId].sort(),
    });

    // Chỉ còn vai trò ở cuộc thi, không còn thuộc đơn vị.
    await prisma.organizerMember.updateMany({ where, data: { revokedAt: new Date() } });
    expect(await list()).toEqual({ status: 200, ids: [assigned.competitionId] });

    await prisma.competitionOrganizer.updateMany({ data: { revokedAt: new Date() } });
    expect((await list()).status).toBe(404);
  });
});

describe("Thành viên đơn vị cấp trên hai cấp", () => {
  const isReadOnly = ({ name }: RouteCase) => READ_FOR_ANCESTOR.has(name);
  const setAncestorRevoked = (revokedAt: Date | null) =>
    prisma.organizerMember.updateMany({
      where: { userId: assigned.userId, organizerUnitId: { not: unitId } },
      data: { revokedAt },
    });

  beforeAll(async () => {
    const factories = createTestFactories(prisma);
    const top = await factories.organizerUnit({ status: "APPROVED", unitType: "YOUTH_UNION" });
    const middle = await factories.organizerUnit({ status: "APPROVED", unitType: "YOUTH_UNION" });
    await prisma.organizerUnit.update({ where: { id: middle.id }, data: { parentId: top.id } });
    await prisma.organizerUnit.update({ where: { id: unitId }, data: { parentId: middle.id } });
    // Mọi vai trò trực tiếp ở đơn vị và cuộc thi đã bị thu hồi, chỉ còn quyền đi theo cây.
    await prisma.competitionOrganizer.updateMany({ data: { revokedAt: new Date() } });
    await prisma.organizerMember.updateMany({ data: { revokedAt: new Date() } });
    await prisma.organizerMember.create({
      data: { organizerUnitId: top.id, userId: assigned.userId, role: "COLLABORATOR" },
    });
  });

  it("xem được danh sách, chi tiết và thống kê; mất quyền ngay khi bị thu hồi", async () => {
    const reads = MANAGE_ROUTES.filter(isReadOnly);
    expect(reads).toHaveLength(READ_FOR_ANCESTOR.size);
    for (const route of reads) expect((await call(route, sibling)).status).toBe(200);
    const list = () =>
      call(
        {
          name: "Danh sách",
          method: "GET",
          load: () => import("@/app/api/v1/organizer/competitions/route"),
        },
        sibling,
        `?unitId=${unitId}`,
      );
    expect(await list()).toMatchObject({ status: 200, body: { meta: { total: 2 } } });

    await setAncestorRevoked(new Date());
    expect((await list()).status).toBe(404);
    for (const route of reads) expect((await call(route, sibling)).status).toBe(404);
    await setAncestorRevoked(null);
  });

  it.each([...MANAGE_ROUTES, ...LEAD_ROUTES].filter((route) => !isReadOnly(route)))(
    "$name bị chặn",
    async (route) => {
      // Vài API kiểm quyền trước khi khóa cuộc thi nên trả 404; sửa và phát hành phải là 403.
      const mustBeForbidden = ["sửa cuộc thi", "phát hành"].includes(route.name);
      const { status } = await call(route, sibling);
      expect(mustBeForbidden ? [403] : [403, 404]).toContain(status);
    },
  );
});
