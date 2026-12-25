import { randomUUID } from "node:crypto";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { defaultResearchDeps, type ResearchDeps } from "./deps";
import {
  inviteResearchCollaboratorRoute,
  listMyResearchInvitationsRoute,
  listResearchCandidatesRoute,
  respondResearchInvitationRoute,
} from "./invitations";
import { submitResearchProjectRoute } from "./workflow";

const HOUR_MS = 3_600_000;

let db: IsolatedTestDatabase;
let factory: TestFactories;

function makeDeps(overrides: Partial<ResearchDeps> = {}): ResearchDeps {
  return {
    ...defaultResearchDeps,
    prisma: () => db.prisma,
    reinviteCooldownMs: 24 * HOUR_MS,
    ...overrides,
  };
}

let currentNow = new Date();
const deps = makeDeps({ now: () => currentNow });
const GET_CANDIDATES = listResearchCandidatesRoute(deps);
const POST_INVITE = inviteResearchCollaboratorRoute(deps);
const GET_MY_INVITES = listMyResearchInvitationsRoute(deps);
const PATCH_RESPOND = respondResearchInvitationRoute(deps);
const POST_SUBMIT = submitResearchProjectRoute(deps);

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t154");
  factory = createTestFactories(db.prisma);
});
beforeEach(async () => {
  currentNow = new Date();
  await db.reset();
});
afterAll(async () => {
  await db?.drop();
});

const projectsUrl = "http://localhost/api/v1/research-projects";
const myInvitesUrl = "http://localhost/api/v1/me/research-invitations";

async function login(user: { id: string; systemRole: string }) {
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t154",
    now: currentNow,
  });
  return { cookie: `${SESSION_COOKIE}=${token}`, [CSRF_HEADER]: deriveCsrfToken(token) };
}

async function createEligibleStudent(
  overrides: {
    universityId?: string;
    fullName?: string;
    email?: string;
    isReadyForTeam?: boolean;
    accountStatus?: string;
    anonRestrictedUntil?: Date | null;
    anonymizedAt?: Date | null;
  } = {},
) {
  const universityId = overrides.universityId ?? (await factory.university()).id;
  return factory.user({
    systemRole: "STUDENT",
    universityId,
    studentCode: `102${Math.floor(Math.random() * 1_000_000)}`,
    isReadyForTeam: overrides.isReadyForTeam ?? true,
    ...(overrides.fullName !== undefined ? { fullName: overrides.fullName } : {}),
    ...(overrides.email !== undefined ? { email: overrides.email } : {}),
    ...(overrides.accountStatus !== undefined ? { accountStatus: overrides.accountStatus } : {}),
    ...(overrides.anonRestrictedUntil !== undefined
      ? { anonRestrictedUntil: overrides.anonRestrictedUntil }
      : {}),
    ...(overrides.anonymizedAt !== undefined ? { anonymizedAt: overrides.anonymizedAt } : {}),
  });
}

function getCandidates(headers: HeadersInit, id: string, query = "", route = GET_CANDIDATES) {
  return route(new Request(`${projectsUrl}/${id}/candidates${query}`, { method: "GET", headers }), {
    params: Promise.resolve({ id }),
  });
}

function postInvite(headers: HeadersInit, id: string, body: unknown, route = POST_INVITE) {
  return route(
    new Request(`${projectsUrl}/${id}/invitations`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

function getMyInvites(headers: HeadersInit, query = "", route = GET_MY_INVITES) {
  return route(new Request(`${myInvitesUrl}${query}`, { method: "GET", headers }));
}

function patchRespond(
  headers: HeadersInit,
  id: string,
  inviteId: string,
  body: unknown,
  route = PATCH_RESPOND,
) {
  return route(
    new Request(`${projectsUrl}/${id}/invitations/${inviteId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id, inviteId }) },
  );
}

function postSubmit(headers: HeadersInit, id: string, route = POST_SUBMIT) {
  return route(new Request(`${projectsUrl}/${id}/submit`, { method: "POST", headers }), {
    params: Promise.resolve({ id }),
  });
}

async function expectError(response: Response, status: number, errorCode: string) {
  expect(response.status).toBe(status);
  const body = (await response.json()) as {
    statusCode: number;
    errorCode: string;
    hint: string;
    correlationId: string;
    details?: Record<string, unknown>;
  };
  expect(body.hint).toMatch(/\S/);
  expect(body).toMatchObject({
    statusCode: status,
    errorCode,
    correlationId: response.headers.get("x-correlation-id"),
  });
  return body;
}

async function draftProjectFixture(status = "DRAFT") {
  const university = await factory.university();
  const lead = await createEligibleStudent({
    universityId: university.id,
    fullName: "Nguyễn Chủ Nhiệm",
  });
  const advisor = await factory.user({ systemRole: "STAFF", universityId: university.id });
  const unit = await factory.organizerUnit({ universityId: university.id, status: "APPROVED" });
  const project = await db.prisma.researchProject.create({
    data: {
      leadId: lead.id,
      advisorId: advisor.id,
      unitId: unit.id,
      title: "Hệ thống cảm biến thông minh",
      summary: "Đo chất lượng không khí trong khuôn viên trường",
      question: "Độ chính xác cảm biến ra sao?",
      objective: "Sai số dưới 5%",
      method: "Đo đối chứng 30 ngày",
      status,
    },
  });
  return { university, lead, advisor, unit, project, leadHeaders: await login(lead) };
}

describe("API-148 · Tìm ứng viên cộng sự (R02, QT13)", () => {
  it("chỉ trả sinh viên ACTIVE có định danh trường và bật sẵn sàng ghép đội, không lộ PII", async () => {
    const { project, leadHeaders, university } = await draftProjectFixture("DRAFT");
    const otherUni = await factory.university();

    const eligibleA = await createEligibleStudent({
      universityId: university.id,
      fullName: "Lê Minh An",
      email: "secret-an@dut.udn.vn",
    });
    const eligibleB = await createEligibleStudent({
      universityId: otherUni.id,
      fullName: "Trần Bảo Bình",
      accountStatus: "ANON_RESTRICTED",
      anonRestrictedUntil: new Date(currentNow.getTime() - 1_000),
    });
    const whitespaceStudent = await createEligibleStudent({
      universityId: university.id,
      fullName: "Mã sinh viên chỉ có khoảng trắng",
    });
    await db.prisma.user.update({
      where: { id: whitespaceStudent.id },
      data: { verificationStatus: "UNVERIFIED", studentCode: "   " },
    });

    // Các tài khoản KHÔNG được phép xuất hiện
    await createEligibleStudent({ fullName: "Chưa Sẵn Sàng", isReadyForTeam: false });
    await factory.user({
      systemRole: "STUDENT",
      fullName: "Chưa Định Danh",
      isReadyForTeam: true,
    });
    await factory.user({
      systemRole: "STAFF",
      universityId: university.id,
      fullName: "Giảng viên An",
      isReadyForTeam: true,
    });
    await createEligibleStudent({ fullName: "Bị Khóa An", accountStatus: "SUSPENDED" });
    await createEligibleStudent({
      fullName: "Đang Hạn Chế An",
      accountStatus: "ANON_RESTRICTED",
      anonRestrictedUntil: new Date(currentNow.getTime() + 60_000),
    });
    await createEligibleStudent({ fullName: "Đã Ẩn Danh An", anonymizedAt: new Date() });

    const res = await getCandidates(leadHeaders, project.id);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: Record<string, unknown>[];
      meta: { page: number; size: number; total: number; totalPages: number };
    };
    expect(body.meta).toEqual({ page: 1, size: 20, total: 2, totalPages: 1 });
    expect(body.data).toEqual([
      { userId: eligibleA.id, displayName: "Lê Minh An", universityId: university.id },
      { userId: eligibleB.id, displayName: "Trần Bảo Bình", universityId: otherUni.id },
    ]);
    for (const item of body.data) {
      expect(Object.keys(item).sort()).toEqual(["displayName", "universityId", "userId"]);
      expect(item).not.toHaveProperty("email");
      expect(item).not.toHaveProperty("studentCode");
      expect(item).not.toHaveProperty("bio");
    }

    // Không cho dò email qua tham số q
    const byEmail = await getCandidates(leadHeaders, project.id, "?q=secret-an");
    expect(byEmail.status).toBe(200);
    expect(((await byEmail.json()) as { data: unknown[] }).data).toEqual([]);

    // Lọc đúng theo tên không phân biệt hoa thường
    const byName = await getCandidates(
      leadHeaders,
      project.id,
      `?q=${encodeURIComponent("minh an")}`,
    );
    expect(byName.status).toBe(200);
    expect(((await byName.json()) as { data: unknown[] }).data).toEqual([
      { userId: eligibleA.id, displayName: "Lê Minh An", universityId: university.id },
    ]);
  });

  it("cho phép mời sinh viên DOMAIN_VERIFIED không có studentCode", async () => {
    const { project, leadHeaders, university } = await draftProjectFixture("DRAFT");
    const verifiedStudent = await createEligibleStudent({
      universityId: university.id,
      fullName: "Sinh Viên Đã Xác Minh",
    });
    await db.prisma.user.update({
      where: { id: verifiedStudent.id },
      data: { verificationStatus: "DOMAIN_VERIFIED", studentCode: null },
    });

    const candidates = await getCandidates(leadHeaders, project.id);
    expect(candidates.status).toBe(200);
    const candidateBody = (await candidates.json()) as {
      data: { userId: string }[];
      meta: { total: number };
    };
    expect(candidateBody.data.map((candidate) => candidate.userId)).toContain(verifiedStudent.id);
    expect(candidateBody.meta.total).toBe(1);

    const invite = await postInvite(leadHeaders, project.id, { userId: verifiedStudent.id });
    expect(invite.status).toBe(201);
  });

  it("trả 404 cho người ngoài/cộng sự/GVHD và 409 khi đề tài không còn DRAFT", async () => {
    const { project, leadHeaders, advisor } = await draftProjectFixture("DRAFT");
    const outsider = await createEligibleStudent();
    const member = await createEligibleStudent();
    await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: member.id, status: "ACCEPTED" },
    });

    await expectError(await getCandidates({}, project.id), 401, "UNAUTHENTICATED");
    await expectError(await getCandidates(await login(outsider), project.id), 404, "NOT_FOUND");
    await expectError(await getCandidates(await login(member), project.id), 404, "NOT_FOUND");
    await expectError(await getCandidates(await login(advisor), project.id), 404, "NOT_FOUND");

    await db.prisma.researchProject.update({
      where: { id: project.id },
      data: { status: "AWAITING_ADVISOR" },
    });
    await expectError(await getCandidates(leadHeaders, project.id), 409, "CONFLICT");
  });
});

describe("API-137, API-149, API-138 · Luồng mời và trả lời cộng sự (R02, QT13)", () => {
  it("NCKH-TC-02: chủ nhiệm mời B → B thấy ở API-149 → C gọi API-138 bị 404 → B chấp nhận → thành ACCEPTED", async () => {
    const { project, lead, leadHeaders } = await draftProjectFixture("DRAFT");
    const b = await createEligibleStudent({ fullName: "Nguyễn Cộng Sự B" });
    const c = await createEligibleStudent({ fullName: "Người Ngoài C" });
    const bHeaders = await login(b);
    const cHeaders = await login(c);

    // Chủ nhiệm mời B
    const inviteRes = await postInvite(leadHeaders, project.id, { userId: b.id });
    expect(inviteRes.status).toBe(201);
    const created = (await inviteRes.json()) as { inviteId: string; status: string };
    expect(created.status).toBe("PENDING");

    // B không còn trong danh sách ứng viên API-148
    const candAfter = await getCandidates(leadHeaders, project.id);
    const candIds = ((await candAfter.json()) as { data: { userId: string }[] }).data.map(
      (x) => x.userId,
    );
    expect(candIds).not.toContain(b.id);

    // B xem lời mời qua API-149
    const myRes = await getMyInvites(bHeaders);
    expect(myRes.status).toBe(200);
    expect(await myRes.json()).toEqual({
      data: [
        {
          inviteId: created.inviteId,
          projectId: project.id,
          projectTitle: project.title,
          inviterName: lead.fullName,
        },
      ],
      meta: { page: 1, size: 20, total: 1, totalPages: 1 },
    });

    // Người ngoài C và chủ nhiệm gọi API-138 trên lời mời của B -> 404 kể cả body sai
    await expectError(
      await patchRespond(cHeaders, project.id, created.inviteId, { accept: "bad" }),
      404,
      "NOT_FOUND",
    );
    await expectError(
      await patchRespond(leadHeaders, project.id, created.inviteId, { accept: true }),
      404,
      "NOT_FOUND",
    );
    // Sai projectId -> 404
    await expectError(
      await patchRespond(bHeaders, randomUUID(), created.inviteId, { accept: true }),
      404,
      "NOT_FOUND",
    );

    // B chấp nhận lời mời
    const acceptRes = await patchRespond(bHeaders, project.id, created.inviteId, { accept: true });
    expect(acceptRes.status).toBe(200);
    expect(await acceptRes.json()).toEqual({ status: "ACCEPTED" });

    // B gọi lại API-138 trên lời mời đã xử lý của chính mình -> 409 CONFLICT
    await expectError(
      await patchRespond(bHeaders, project.id, created.inviteId, { accept: false }),
      409,
      "CONFLICT",
    );

    // API-149 của B không còn lời mời này
    const myAfter = await getMyInvites(bHeaders);
    expect(((await myAfter.json()) as { data: unknown[] }).data).toEqual([]);

    // Chủ nhiệm mời lại B khi đang ACCEPTED -> 409 CONFLICT
    await expectError(await postInvite(leadHeaders, project.id, { userId: b.id }), 409, "CONFLICT");
  });

  it("API-137 trả 409 cho lời mời PENDING dù người nhận đã tắt sẵn sàng, không sửa dòng cũ", async () => {
    const { project, leadHeaders } = await draftProjectFixture("DRAFT");
    const b = await createEligibleStudent();
    const first = await postInvite(leadHeaders, project.id, { userId: b.id });
    expect(first.status).toBe(201);
    const { inviteId } = (await first.json()) as { inviteId: string };
    const before = await db.prisma.researchMember.findUniqueOrThrow({ where: { id: inviteId } });

    await db.prisma.user.update({ where: { id: b.id }, data: { isReadyForTeam: false } });
    await expectError(await postInvite(leadHeaders, project.id, { userId: b.id }), 409, "CONFLICT");
    const after = await db.prisma.researchMember.findUniqueOrThrow({ where: { id: inviteId } });
    expect(after).toMatchObject({ id: before.id, status: "PENDING", updatedAt: before.updatedAt });
  });

  it("NCKH-TC-03: chặn mời khi đề tài không còn DRAFT, kiểm CSRF/ứng viên không hợp lệ", async () => {
    const { project, lead, leadHeaders } = await draftProjectFixture("DRAFT");
    const candidate = await createEligibleStudent();
    const notReady = await createEligibleStudent({ isReadyForTeam: false });

    // Thiếu CSRF -> 403
    await expectError(
      await postInvite({ cookie: leadHeaders.cookie }, project.id, { userId: candidate.id }),
      403,
      "CSRF_INVALID",
    );

    // Tự mời chính mình hoặc mời sinh viên chưa bật sẵn sàng -> 400 VALIDATION_ERROR
    await expectError(
      await postInvite(leadHeaders, project.id, { userId: lead.id }),
      400,
      "VALIDATION_ERROR",
    );
    await expectError(
      await postInvite(leadHeaders, project.id, { userId: notReady.id }),
      400,
      "VALIDATION_ERROR",
    );

    // Đề tài chuyển AWAITING_ADVISOR -> 409 CONFLICT
    await db.prisma.researchProject.update({
      where: { id: project.id },
      data: { status: "AWAITING_ADVISOR" },
    });
    await expectError(
      await postInvite(leadHeaders, project.id, { userId: candidate.id }),
      409,
      "CONFLICT",
    );
    expect(await db.prisma.researchMember.count({ where: { projectId: project.id } })).toBe(0);
  });

  it("NCKH-TC-04: từ chối → sau 1 giờ bị 409 kèm details.availableAt & ẩn ở API-148 → sau 24 giờ mời lại dùng cùng inviteId", async () => {
    const baseTime = new Date("2026-12-18T08:00:00.000Z");
    currentNow = baseTime;

    const { project, leadHeaders } = await draftProjectFixture("DRAFT");
    const b = await createEligibleStudent({ fullName: "Phạm Thời Gian" });
    const bHeaders = await login(b);

    // Mời lần 1 và B từ chối tại t = 0
    const inv1 = await postInvite(leadHeaders, project.id, { userId: b.id });
    expect(inv1.status).toBe(201);
    const { inviteId } = (await inv1.json()) as { inviteId: string };

    const decl = await patchRespond(bHeaders, project.id, inviteId, { accept: false });
    expect(decl.status).toBe(200);
    expect(await decl.json()).toEqual({ status: "DECLINED" });

    // Ngay trước mốc 24 giờ: vẫn còn cooldown
    currentNow = new Date(baseTime.getTime() + 24 * HOUR_MS - 1_000);
    const cand1h = await getCandidates(leadHeaders, project.id);
    expect(
      ((await cand1h.json()) as { data: { userId: string }[] }).data.map((x) => x.userId),
    ).not.toContain(b.id);

    const err1h = await expectError(
      await postInvite(leadHeaders, project.id, { userId: b.id }),
      409,
      "CONFLICT",
    );
    expect(err1h.details?.availableAt).toBe(
      new Date(baseTime.getTime() + 24 * HOUR_MS).toISOString(),
    );

    const errBefore = await expectError(
      await postInvite(leadHeaders, project.id, { userId: b.id }),
      409,
      "CONFLICT",
    );
    expect(errBefore.details?.availableAt).toBe(
      new Date(baseTime.getTime() + 24 * HOUR_MS).toISOString(),
    );

    // Sau đúng 24 giờ: hết cooldown → hiện lại ở API-148 và mời lại cập nhật đúng dòng cũ
    currentNow = new Date(baseTime.getTime() + 24 * HOUR_MS);
    const cand24h = await getCandidates(leadHeaders, project.id);
    expect(
      ((await cand24h.json()) as { data: { userId: string }[] }).data.map((x) => x.userId),
    ).toContain(b.id);

    const inv2 = await postInvite(leadHeaders, project.id, { userId: b.id });
    expect(inv2.status).toBe(201);
    expect(await inv2.json()).toEqual({ inviteId, status: "PENDING" });

    const rows = await db.prisma.researchMember.findMany({
      where: { projectId: project.id, userId: b.id },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: inviteId, status: "PENDING" });
  });

  it("NCKH-TC-04: lời mời EXPIRED được mời lại sau đủ cooldown khi đề tài trở lại DRAFT", async () => {
    const baseTime = new Date("2026-12-18T08:00:00.000Z");
    currentNow = baseTime;
    const { project, leadHeaders } = await draftProjectFixture("DRAFT");
    const b = await createEligibleStudent();
    const first = await postInvite(leadHeaders, project.id, { userId: b.id });
    const { inviteId } = (await first.json()) as { inviteId: string };
    await db.prisma.researchMember.update({
      where: { id: inviteId },
      data: { status: "EXPIRED", updatedAt: baseTime },
    });
    currentNow = new Date(baseTime.getTime() + 24 * HOUR_MS - 1_000);
    const early = await expectError(
      await postInvite(leadHeaders, project.id, { userId: b.id }),
      409,
      "CONFLICT",
    );
    expect(early.details?.availableAt).toBe(
      new Date(baseTime.getTime() + 24 * HOUR_MS).toISOString(),
    );
    currentNow = new Date(baseTime.getTime() + 24 * HOUR_MS);
    const again = await postInvite(leadHeaders, project.id, { userId: b.id });
    expect(again.status).toBe(201);
    expect(await again.json()).toEqual({ inviteId, status: "PENDING" });
  });

  it("NCKH-TC-05: sau khi chủ nhiệm gửi thuyết minh (API-139), API-149 không còn lời mời và API-138 trả 409", async () => {
    const { project, leadHeaders } = await draftProjectFixture("DRAFT");
    const b = await createEligibleStudent();
    const bHeaders = await login(b);

    const invRes = await postInvite(leadHeaders, project.id, { userId: b.id });
    expect(invRes.status).toBe(201);
    const { inviteId } = (await invRes.json()) as { inviteId: string };

    const submitRes = await postSubmit(leadHeaders, project.id);
    expect(submitRes.status).toBe(200);
    expect(await submitRes.json()).toEqual({ status: "AWAITING_ADVISOR", expiredInvitations: 1 });

    const myRes = await getMyInvites(bHeaders);
    expect(myRes.status).toBe(200);
    expect(((await myRes.json()) as { data: unknown[] }).data).toEqual([]);

    await expectError(
      await patchRespond(bHeaders, project.id, inviteId, { accept: true }),
      409,
      "CONFLICT",
    );
  });
});

describe("Tranh chấp đồng thời trên PostgreSQL thật (T-154 ↔ T-155)", () => {
  it("hai yêu cầu API-138 song song (accept vs decline): đúng 1 thắng (200), 1 nhận 409", async () => {
    const { project, leadHeaders } = await draftProjectFixture("DRAFT");
    const b = await createEligibleStudent();
    const bHeaders = await login(b);

    const invRes = await postInvite(leadHeaders, project.id, { userId: b.id });
    const { inviteId } = (await invRes.json()) as { inviteId: string };

    const [r1, r2] = await Promise.all([
      patchRespond(bHeaders, project.id, inviteId, { accept: true }),
      patchRespond(bHeaders, project.id, inviteId, { accept: false }),
    ]);

    expect([r1.status, r2.status].sort((a, bStatus) => a - bStatus)).toEqual([200, 409]);
  });

  it("API-138 (chấp nhận) song song với API-139 (gửi thuyết minh) không deadlock và không ghi đè ACCEPTED", async () => {
    const { project, leadHeaders } = await draftProjectFixture("DRAFT");
    const b = await createEligibleStudent();
    const bHeaders = await login(b);

    const invRes = await postInvite(leadHeaders, project.id, { userId: b.id });
    const { inviteId } = (await invRes.json()) as { inviteId: string };

    const [respondRes, submitRes] = await Promise.all([
      patchRespond(bHeaders, project.id, inviteId, { accept: true }),
      postSubmit(leadHeaders, project.id),
    ]);

    expect(submitRes.status).toBe(200);
    expect([200, 409]).toContain(respondRes.status);

    const saved = await db.prisma.researchMember.findUniqueOrThrow({ where: { id: inviteId } });
    if (respondRes.status === 200) {
      expect(saved.status).toBe("ACCEPTED");
    } else {
      expect(saved.status).toBe("EXPIRED");
    }
  });

  it("API-137 (mời) song song với API-139 (gửi thuyết minh) không để sót lời mời PENDING", async () => {
    const { project, leadHeaders } = await draftProjectFixture("DRAFT");
    const b = await createEligibleStudent();

    const [inviteRes, submitRes] = await Promise.all([
      postInvite(leadHeaders, project.id, { userId: b.id }),
      postSubmit(leadHeaders, project.id),
    ]);

    expect(submitRes.status).toBe(200);
    expect([201, 409]).toContain(inviteRes.status);

    expect(
      await db.prisma.researchMember.count({
        where: { projectId: project.id, status: "PENDING" },
      }),
    ).toBe(0);
  });
});

describe("Giới hạn 5 sinh viên mỗi đề tài (QT13, QĐ 3226/QĐ-ĐHĐN)", () => {
  async function addMembers(projectId: string, count: number, status: string) {
    const members = [];
    for (let index = 0; index < count; index += 1) {
      const user = await createEligibleStudent();
      const member = await db.prisma.researchMember.create({
        data: { projectId, userId: user.id, status },
      });
      members.push({ user, member });
    }
    return members;
  }

  it("API-137 trả 409 khi đã có chủ nhiệm và 4 cộng sự", async () => {
    const { project, leadHeaders } = await draftProjectFixture();
    await addMembers(project.id, 4, "ACCEPTED");
    const candidate = await createEligibleStudent();

    const response = await postInvite(leadHeaders, project.id, { userId: candidate.id });

    expect(response.status).toBe(409);
    expect(await db.prisma.researchMember.count({ where: { projectId: project.id } })).toBe(4);
  });

  it("API-138: đề tài đã đủ người thì không nhận lời được nhưng vẫn từ chối được", async () => {
    const { project } = await draftProjectFixture();
    await addMembers(project.id, 4, "ACCEPTED");
    const [late] = await addMembers(project.id, 1, "PENDING");
    const headers = await login(late!.user);

    const accepted = await patchRespond(headers, project.id, late!.member.id, { accept: true });
    expect(accepted.status).toBe(409);

    const declined = await patchRespond(headers, project.id, late!.member.id, { accept: false });
    expect(declined.status).toBe(200);
  });

  it("hai người nhận lời song song chỉ một người lấy được chỗ cuối", async () => {
    const { project } = await draftProjectFixture();
    await addMembers(project.id, 3, "ACCEPTED");
    const pending = await addMembers(project.id, 2, "PENDING");
    const headers = await Promise.all(pending.map(({ user }) => login(user)));

    const responses = await Promise.all(
      pending.map(({ member }, index) =>
        patchRespond(headers[index]!, project.id, member.id, { accept: true }),
      ),
    );

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const acceptedCount = await db.prisma.researchMember.count({
      where: { projectId: project.id, status: "ACCEPTED" },
    });
    expect(acceptedCount).toBe(4);
  });
});
