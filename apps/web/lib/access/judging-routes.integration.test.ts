// Quyền theo từng cuộc thi ở phân công chấm, kết quả và xuất dữ liệu (N14, QT9, QT10, T-437), chạy đúng
// các route của Next. Cần DATABASE_URL.
import { createHash, randomBytes } from "node:crypto";

import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { publishDueRound } from "@ud-nexus/results-publisher";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { createRoundResultsFixture } from "@/lib/judging/results-fixture";

const state: { prisma?: unknown } = vi.hoisted(() => ({}));
vi.mock("@/lib/db", () => ({ getPrisma: () => state.prisma }));

const HOUR_MS = 60 * 60 * 1000;

type Handler = (
  request: Request,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;
type Fixture = Awaited<ReturnType<typeof createRoundResultsFixture>>;

interface Target {
  readonly fixture: Fixture;
  readonly params: Readonly<Record<string, string>>;
  readonly submissionId: string;
}

interface RouteCase {
  readonly name: string;
  readonly method: "GET" | "POST" | "PUT" | "PATCH";
  readonly load: () => Promise<unknown>;
  readonly query?: (target: Target) => string;
  readonly body?: (target: Target) => unknown;
}

const PUBLISH = () => import("@/app/api/v1/organizer/rounds/[roundId]/results/publish/route");
const ASSIGN = () => import("@/app/api/v1/organizer/rounds/[roundId]/judge-assignments/route");
const COUNCIL = () => import("@/app/api/v1/rounds/[roundId]/council/route");

const COLLABORATOR_ROUTES: readonly RouteCase[] = [
  {
    name: "xem hội đồng chấm",
    method: "GET",
    load: () => import("@/app/api/v1/organizer/competitions/[competitionId]/judges/route"),
  },
  { name: "xem phân công", method: "GET", load: ASSIGN },
  {
    name: "phân công",
    method: "POST",
    load: ASSIGN,
    body: ({ submissionId }) => ({
      mode: "AUTO",
      assignments: [{ submissionId, judgeIds: [] }],
    }),
  },
  {
    name: "thay giám khảo",
    method: "POST",
    load: () => import("@/app/api/v1/organizer/judge-assignments/[assignmentId]/replace/route"),
    body: ({ params }) => ({ newJudgeId: params.judgeId, reason: "Quá hạn chấm" }),
  },
  {
    name: "mở khóa bảng điểm",
    method: "POST",
    load: () => import("@/app/api/v1/organizer/scores/[scoreId]/unlock/route"),
    body: () => ({ reason: "Nhập nhầm điểm" }),
  },
  {
    name: "rà soát khoa",
    method: "PUT",
    load: () =>
      import("@/app/api/v1/organizer/competitions/[competitionId]/judges/[judgeId]/teams/[teamId]/faculty-review/route"),
    body: ({ fixture }) => ({
      status: "CLEARED",
      reason: "Đã đối chiếu",
      evidence: "Hồ sơ 1",
      reviewedMemberIds: [fixture.student.id],
    }),
  },
  {
    name: "rút giám khảo",
    method: "POST",
    load: () =>
      import("@/app/api/v1/organizer/competitions/[competitionId]/invitations/[invitationId]/revoke/route"),
    body: () => ({ reason: "Bận việc" }),
  },
  {
    name: "tổng hợp điểm",
    method: "GET",
    load: () => import("@/app/api/v1/organizer/rounds/[roundId]/rankings/route"),
  },
  {
    name: "lưu dự thảo",
    method: "PUT",
    load: () => import("@/app/api/v1/organizer/rounds/[roundId]/results/route"),
    body: ({ fixture }) => fixture.payload,
  },
  {
    name: "xem trước công bố",
    method: "GET",
    load: () => import("@/app/api/v1/organizer/rounds/[roundId]/results/preview/route"),
  },
  {
    name: "xuất Excel",
    method: "GET",
    load: () =>
      import("@/app/api/v1/organizer/competitions/[competitionId]/exports/report.xlsx/route"),
    query: ({ params }) => `?roundId=${params.roundId}`,
  },
];

const PUBLISH_ROUTES: readonly RouteCase[] = [
  { name: "công bố ngay", method: "POST", load: PUBLISH, body: () => ({}) },
  {
    name: "hẹn giờ công bố",
    method: "POST",
    load: PUBLISH,
    body: () => ({ publishAt: new Date(Date.now() + HOUR_MS).toISOString() }),
  },
  {
    name: "hủy hẹn giờ",
    method: "POST",
    load: PUBLISH,
    body: () => ({ cancelSchedule: true }),
  },
];

let db: TestDatabase;
let prisma: PrismaClient;
let assigned: Target;
let sibling: Target;
let collaboratorId: string;
let headers: Record<string, string>;

/** Cuộc thi đang chấm, đủ điểm để lập dự thảo; `userId` là Cộng tác viên của đơn vị sở hữu. */
async function createTarget(userId: string): Promise<Target> {
  const fixture = await createRoundResultsFixture(prisma, new Date());
  const { organizerUnitId, id: competitionId } = fixture.competition;
  await prisma.organizerMember.create({
    data: { organizerUnitId, userId, role: "COLLABORATOR" },
  });
  const team = fixture.teams[0]!;
  const score = team.scores[0]!;
  const judgeId = fixture.judges[0]!.id;
  const invitation = await prisma.invitation.findFirstOrThrow({
    where: { competitionId, acceptedById: judgeId },
  });
  return {
    fixture,
    submissionId: score.submissionId,
    params: {
      competitionId,
      roundId: fixture.round.id,
      judgeId,
      teamId: team.id,
      invitationId: invitation.id,
      assignmentId: score.assignmentId,
      scoreId: score.id,
      userId,
    },
  };
}

/** Rà soát khoa chỉ mở cho giám khảo đã khai báo xung đột theo khoa. */
async function declareFacultyConflict({ params }: Target): Promise<void> {
  await prisma.judgeConflict.create({
    data: {
      competitionId: params.competitionId!,
      judgeId: params.judgeId!,
      faculty: "Khoa Công nghệ thông tin",
      kind: "OTHER",
      reason: "Cùng khoa",
    },
  });
}

async function signIn(userId: string): Promise<Record<string, string>> {
  const now = new Date();
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const { token } = await createSession(prisma, {
    userId,
    systemRole: user.systemRole,
    userAgent: "vitest",
    now,
  });
  await prisma.consentRecord.create({
    data: {
      userId,
      purpose: "CORE_PROCESSING",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    },
  });
  return { cookie: `${SESSION_COOKIE}=${token}`, [CSRF_HEADER]: deriveCsrfToken(token) };
}

beforeEach(async () => {
  if (db === undefined) {
    db = await createTestDatabase("it_judging_routes");
    prisma = db.prisma;
    state.prisma = prisma;
  }
  const collaborator = await createTestFactories(prisma).user({ systemRole: "STUDENT" });
  collaboratorId = collaborator.id;
  assigned = await createTarget(collaboratorId);
  sibling = await createTarget(collaboratorId);
  await prisma.competitionOrganizer.create({
    data: {
      competitionId: assigned.params.competitionId!,
      userId: collaboratorId,
      role: "COLLABORATOR",
    },
  });
  headers = await signIn(collaboratorId);
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

async function call(route: RouteCase, target: Target, as = headers) {
  const handler = ((await route.load()) as Record<string, Handler>)[route.method];
  if (handler === undefined) throw new Error(`Route không có ${route.method}`);
  const body = route.body?.(target);
  const response = await handler(
    new Request(`http://localhost/api/v1/organizer${route.query?.(target) ?? ""}`, {
      method: route.method,
      headers: { ...as, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve({ ...target.params }) },
  );
  const text = await response.text();
  const isJson = response.headers.get("content-type")?.includes("json") ?? false;
  return { status: response.status, body: isJson ? (JSON.parse(text) as unknown) : null };
}

const routeNamed = (name: string) =>
  [...COLLABORATOR_ROUTES, ...PUBLISH_ROUTES].find((route) => route.name === name)!;

function setCompetitionRole(role: "LEAD" | "COLLABORATOR") {
  return prisma.competitionOrganizer.updateMany({
    where: { competitionId: assigned.params.competitionId, userId: collaboratorId },
    data: { role },
  });
}

describe("Cộng tác viên của cuộc thi A (T-437)", () => {
  it("nhận 404 ở mọi API chấm và kết quả của cuộc thi B", async () => {
    await declareFacultyConflict(sibling);
    for (const route of [...COLLABORATOR_ROUTES, ...PUBLISH_ROUTES]) {
      expect(await call(route, sibling), route.name).toMatchObject({
        status: 404,
        body: { errorCode: "NOT_FOUND" },
      });
    }
  });

  it("dùng được các API của cuộc thi A, trừ ba thao tác công bố nhận 403", async () => {
    await declareFacultyConflict(assigned);
    for (const route of COLLABORATOR_ROUTES) {
      // 400 cũng không đạt: khi đó request bị chặn trước lớp kiểm quyền.
      expect([400, 401, 403, 404], route.name).not.toContain((await call(route, assigned)).status);
    }
    for (const route of PUBLISH_ROUTES) {
      expect(await call(route, assigned), route.name).toMatchObject({
        status: 403,
        body: { errorCode: "FORBIDDEN" },
      });
    }
  });

  it("xem hội đồng xét giải của cuộc thi A, không thấy của cuộc thi B", async () => {
    await prisma.competition.updateMany({ data: { councilRequired: true } });
    const route: RouteCase = { name: "hội đồng", method: "GET", load: COUNCIL };
    expect((await call(route, assigned)).status).toBe(200);
    expect((await call(route, sibling)).status).toBe(404);
  });
});

describe("Chủ trì cuộc thi (T-437)", () => {
  it("công bố được dù chỉ là Cộng tác viên của đơn vị; bị hạ vai trò thì lịch hẹn bị hủy", async () => {
    expect((await call(routeNamed("lưu dự thảo"), assigned)).status).toBe(200);
    await setCompetitionRole("LEAD");
    expect((await call(routeNamed("hẹn giờ công bố"), assigned)).status).toBe(202);

    await setCompetitionRole("COLLABORATOR");
    const due = { roundId: assigned.params.roundId!, now: new Date(Date.now() + 2 * HOUR_MS) };
    expect(await publishDueRound(prisma, due)).toEqual({ status: "SCHEDULER_FORBIDDEN" });

    await setCompetitionRole("LEAD");
    expect((await call(routeNamed("hẹn giờ công bố"), assigned)).status).toBe(202);
    expect(await publishDueRound(prisma, due)).toMatchObject({ status: "PUBLISHED" });
  });
});

describe("Người trong Ban Tổ Chức không chấm cuộc thi của mình (T-437)", () => {
  it("không phân công được giám khảo đang ở BTC, thủ công báo lỗi còn tự động bỏ qua", async () => {
    const { fixture, params, submissionId } = assigned;
    await prisma.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId: params.competitionId!,
        email: "btc-judge@example.test",
        tokenHash: randomBytes(32).toString("hex"),
        status: "ACCEPTED",
        acceptedById: collaboratorId,
        acceptedAt: new Date(),
        coiDeclaredAt: new Date(),
        expiresAt: new Date(Date.now() + HOUR_MS),
        invitedById: fixture.organizer.id,
      },
    });
    const manual: RouteCase = {
      ...routeNamed("phân công"),
      body: () => ({
        mode: "MANUAL",
        assignments: [{ submissionId, judgeIds: [collaboratorId] }],
      }),
    };
    expect(await call(manual, assigned)).toMatchObject({
      status: 409,
      body: { errorCode: "CONFLICT", details: { reason: "JUDGE_IS_ORGANIZER" } },
    });

    // Thiếu một giám khảo: chế độ tự động phải báo thiếu người thay vì chọn người trong BTC.
    const scoreId = params.scoreId!;
    await prisma.scoreItem.deleteMany({ where: { scoreId } });
    await prisma.score.delete({ where: { id: scoreId } });
    await prisma.judgeAssignment.delete({ where: { id: params.assignmentId } });
    await prisma.invitation.update({
      where: { id: params.invitationId },
      data: { status: "REVOKED", revokedAt: new Date(), revokedById: fixture.organizer.id },
    });
    expect(await call(routeNamed("phân công"), assigned)).toMatchObject({
      status: 409,
      body: { errorCode: "MIN_JUDGES_REQUIRED" },
    });
    expect(await prisma.judgeAssignment.count({ where: { judgeId: collaboratorId } })).toBe(0);
  });

  it("đang ở BTC thì không nhận được lời mời giám khảo, lời mời vẫn còn chờ", async () => {
    const token = randomBytes(32).toString("base64url");
    const user = await prisma.user.findUniqueOrThrow({ where: { id: collaboratorId } });
    const invitation = await prisma.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId: assigned.params.competitionId!,
        email: user.email,
        tokenHash: createHash("sha256").update(token).digest("hex"),
        status: "PENDING",
        expiresAt: new Date(Date.now() + HOUR_MS),
        invitedById: assigned.fixture.organizer.id,
      },
    });
    const accept: RouteCase = {
      name: "nhận lời mời",
      method: "POST",
      load: () => import("@/app/api/v1/invitations/[token]/accept/route"),
    };
    const target = { ...assigned, params: { token } };
    expect(await call(accept, target)).toMatchObject({
      status: 409,
      body: { errorCode: "CONFLICT" },
    });
    const where = { id: invitation.id };
    expect(await prisma.invitation.findUnique({ where })).toMatchObject({ status: "PENDING" });

    await prisma.competitionOrganizer.updateMany({
      where: { userId: collaboratorId },
      data: { revokedAt: new Date() },
    });
    expect((await call(accept, target)).status).toBe(200);
  });

  it("đã được phân công chấm thì không thêm vào BTC", async () => {
    const { fixture, params } = assigned;
    await prisma.organizerMember.create({
      data: {
        organizerUnitId: fixture.competition.organizerUnitId,
        userId: params.judgeId!,
        role: "COLLABORATOR",
      },
    });
    const assign: RouteCase = {
      name: "thêm vào BTC",
      method: "PUT",
      load: () =>
        import("@/app/api/v1/organizer/competitions/[competitionId]/organizers/[userId]/route"),
      body: () => ({ role: "COLLABORATOR" }),
    };
    const lead = await signIn(fixture.organizer.id);
    const target = { ...assigned, params: { ...params, userId: params.judgeId! } };
    expect(await call(assign, target, lead)).toMatchObject({
      status: 409,
      body: { errorCode: "CONFLICT" },
    });
  });

  it("đang chấm cuộc thi của đơn vị thì không lên Chủ trì đơn vị cho tới khi công bố kết quả", async () => {
    const { fixture, params } = assigned;
    const { organizerUnitId, id: competitionId } = fixture.competition;
    await prisma.organizerMember.create({
      data: { organizerUnitId, userId: params.judgeId!, role: "COLLABORATOR" },
    });
    const promote: RouteCase = {
      name: "nâng lên Chủ trì đơn vị",
      method: "PATCH",
      load: () => import("@/app/api/v1/organizer/units/[unitId]/members/[userId]/route"),
      body: () => ({ role: "LEAD" }),
    };
    const lead = await signIn(fixture.organizer.id);
    const target = { ...assigned, params: { unitId: organizerUnitId, userId: params.judgeId! } };
    expect(await call(promote, target, lead)).toMatchObject({
      status: 409,
      body: { errorCode: "CONFLICT" },
    });

    await prisma.competition.update({
      where: { id: competitionId },
      data: { status: "RESULTS_PUBLISHED" },
    });
    expect((await call(promote, target, lead)).status).toBe(200);
  });

  it("đang chấm cuộc thi của đơn vị thì không nhận được lời mời làm Chủ trì đơn vị", async () => {
    const { fixture, params } = assigned;
    const token = randomBytes(32).toString("base64url");
    const judge = await prisma.user.findUniqueOrThrow({ where: { id: params.judgeId! } });
    const invitation = await prisma.invitation.create({
      data: {
        kind: "ORGANIZER_MEMBER",
        memberRole: "LEAD",
        organizerUnitId: fixture.competition.organizerUnitId,
        email: judge.email,
        tokenHash: createHash("sha256").update(token).digest("hex"),
        status: "PENDING",
        expiresAt: new Date(Date.now() + HOUR_MS),
        invitedById: fixture.organizer.id,
      },
    });
    const accept: RouteCase = {
      name: "nhận lời mời Chủ trì đơn vị",
      method: "POST",
      load: () => import("@/app/api/v1/invitations/[token]/accept/route"),
    };
    const target = { ...assigned, params: { token } };
    expect(await call(accept, target, await signIn(judge.id))).toMatchObject({
      status: 409,
      body: { errorCode: "CONFLICT" },
    });
    expect(await prisma.invitation.findUnique({ where: { id: invitation.id } })).toMatchObject({
      status: "PENDING",
    });
  });
});
