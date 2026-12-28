import { randomUUID } from "node:crypto";

import { errorBodySchema } from "@ud-nexus/core";
import { verifyAuditLogIntegrity } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { classifyCertificate, classifyTeam } from "@/components/results/outcome-logic";
import { createSession, deriveCsrfToken, SESSION_COOKIE } from "@/lib/auth/session";
import * as storage from "@/lib/competitions/storage";

import { teamResultsRoutes } from "./team-results-handlers";

const NOW = new Date("2027-01-10T10:00:00Z");
const PUBLISHED_AT = new Date("2027-01-06T10:00:00Z");
// eslint-disable-next-line turbo/no-undeclared-env-vars -- Chỉ test:integration chạy trực tiếp qua pnpm cần fixture MinIO này.
const CERTIFICATE_FIXTURE_KEY = process.env.T066_TEST_CERTIFICATE_KEY;
const choiceAction = "RESULT_POST_CHOICE_SET";

let db: TestDatabase;
let universityId: string;
let unitId: string;
let leader: Awaited<ReturnType<typeof login>>;
let member: typeof leader;
let outsider: typeof leader;
let former: typeof leader;
let recent: typeof leader;
const routes = teamResultsRoutes(
  () => db.prisma,
  () => NOW,
);

async function login(name: string) {
  const { id } = await db.prisma.user.create({
    data: {
      email: `${name}@example.org`,
      fullName: name,
      systemRole: "STUDENT",
      authProvider: "GOOGLE",
      providerSubject: name,
      verificationStatus: "DOMAIN_VERIFIED",
      universityId,
    },
  });
  const { token } = await createSession(db.prisma, {
    userId: id,
    systemRole: "STUDENT",
    userAgent: "test",
    now: NOW,
  });
  return { id, token };
}

beforeAll(async () => {
  db = await createTestDatabase("it_t066");
  universityId = (await db.prisma.university.create({ data: { code: "DUT", name: "DUT" } })).id;
  [leader, member, outsider, former, recent] = await Promise.all([
    login("leader"),
    login("member"),
    login("outsider"),
    login("former"),
    login("recent"),
  ]);
  unitId = (
    await db.prisma.organizerUnit.create({
      data: {
        universityId,
        name: "BTC T-066",
        unitType: "CLUB",
        contactUserId: leader.id,
        contactName: "Đầu mối",
        contactEmail: "organizer@example.org",
      },
    })
  ).id;
});

afterAll(async () => {
  await db?.drop();
});

async function makeCompetition() {
  return db.prisma.competition.create({
    data: {
      organizerUnitId: unitId,
      slug: `t066-${randomUUID()}`,
      title: "Cuộc thi T-066",
      template: "HACKATHON_48H",
      registrationDeadline: new Date("2027-01-01"),
      minTeamSize: 1,
      maxTeamSize: 5,
      createdById: leader.id,
    },
  });
}

async function setup() {
  const { id: competitionId } = await makeCompetition();
  const teamData = { competitionId, source: "DIRECT" };
  const team = await db.prisma.team.create({ data: { ...teamData, name: "Đội của tôi" } });
  const other = await db.prisma.team.create({ data: { ...teamData, name: "Đội khác" } });
  const joinedAt = new Date("2026-12-30T10:00:00Z");
  await db.prisma.teamMember.createMany({
    data: [
      { userId: leader.id, teamId: team.id, role: "LEADER", joinedAt },
      { userId: member.id, teamId: team.id, role: "MEMBER", joinedAt },
      { userId: outsider.id, teamId: other.id, role: "LEADER", joinedAt },
    ].map((membership) => ({ ...membership, universityId, competitionId })),
  });
  const makeRound = (seq: number, roundCompetitionId = competitionId) =>
    db.prisma.round.create({
      data: {
        competitionId: roundCompetitionId,
        seq,
        name: `Vòng ${seq}`,
        opensAt: new Date("2027-01-02"),
        submissionDeadline: new Date("2027-01-05"),
      },
    });
  const round = await makeRound(1);
  const makeResult = (
    options: {
      teamId?: string;
      roundId?: string;
      status?: "PUBLISHED" | "STAGED";
      outcome?: "ELIMINATED" | "ADVANCED" | "AWARDED";
      certificateKey?: string;
    } = {},
  ) => {
    const {
      teamId = team.id,
      roundId = round.id,
      status = "PUBLISHED",
      outcome = "ELIMINATED",
      certificateKey,
    } = options;
    return db.prisma.competitionResult.create({
      data: {
        competitionId,
        roundId,
        teamId,
        status,
        outcome,
        publishedAt: status === "PUBLISHED" ? PUBLISHED_AT : null,
        awardTitle: outcome === "AWARDED" ? "Giải Nhất" : null,
        councilComment: "Nhận xét riêng",
        medal: null,
        publicSummary: "Chưa được phép đưa lên Bảng tin",
        averageScore: 7.25,
        internalRank: 2,
        tieBreakNote: "Thông tin phá hòa",
        certificateKey,
      },
    });
  };
  return { team, other, round, makeRound, makeResult };
}

function call(
  action: keyof typeof routes,
  teamId: string,
  actor?: typeof leader,
  resultId?: string,
  postChoice = "ARCHIVE_PRIVATE",
  csrf = true,
  content?: string,
) {
  const headers = new Headers();
  if (actor) headers.set("cookie", `${SESSION_COOKIE}=${actor.token}`);
  const base = `http://localhost/api/v1/teams/${teamId}/results`;
  const context = { params: Promise.resolve({ teamId, resultId }) };
  if (action === "list") return routes.list(new Request(base, { headers }), context);
  if (action === "certificate") {
    return routes.certificate(new Request(`${base}/${resultId}/certificate`, { headers }), context);
  }
  if (actor && csrf) headers.set("x-csrf-token", deriveCsrfToken(actor.token));
  headers.set("content-type", "application/json");
  return routes.choose(
    new Request(`${base}/${resultId}/post-choice`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ postChoice, content }),
    }),
    context,
  );
}

async function expectProblem(response: Response, status: number, errorCode: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const problem = errorBodySchema.parse(await response.json());
  expect(problem.errorCode).toBe(errorCode);
  expect(problem.hint).not.toBe("");
}

describe("API-39 — kết quả bảo mật", () => {
  it("vẫn trả kết quả đã công bố khi kho chứng nhận trả 503 hoặc quá hạn", async () => {
    const { team, makeRound, makeResult } = await setup();
    const unavailable = await makeResult({ outcome: "AWARDED", certificateKey: "offline.png" });
    const slow = await makeResult({
      roundId: (await makeRound(2)).id,
      outcome: "AWARDED",
      certificateKey: "slow.png",
    });
    const available = await makeResult({
      roundId: (await makeRound(3)).id,
      outcome: "AWARDED",
      certificateKey: "available.png",
    });
    const readObject = vi
      .spyOn(storage, "readS3Object")
      .mockImplementation(async (key, options) => {
        if (key === unavailable.certificateKey) return new Response(null, { status: 503 });
        if (key === slow.certificateKey) {
          const { signal } = options;
          if (!signal) throw new Error("Thiếu giới hạn thời gian đọc kho");
          return new Promise<Response>((_, reject) => {
            signal.addEventListener(
              "abort",
              () => reject(new Error("Đọc kho chứng nhận quá hạn")),
              {
                once: true,
              },
            );
          });
        }
        return new Response(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), { status: 206 });
      });

    try {
      const response = await call("list", team.id, member);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.json()).toMatchObject([
        { resultId: available.id, certificateAvailable: true },
        { resultId: slow.id, certificateAvailable: false },
        { resultId: unavailable.id, certificateAvailable: false },
      ]);
      const slowRead = readObject.mock.calls.find(([key]) => key === slow.certificateKey);
      expect(slowRead?.[1].signal?.aborted).toBe(true);
    } finally {
      readObject.mockRestore();
    }
  });

  it("chỉ trả các trường theo hợp đồng cho thành viên, với vòng mới nhất trước", async () => {
    const { team, other, makeRound, makeResult } = await setup();
    const first = await makeResult({ outcome: "ADVANCED" });
    const second = await makeResult({
      roundId: (await makeRound(2)).id,
      certificateKey: "must-not-check-for-eliminated.png",
    });
    await makeResult({ roundId: (await makeRound(3)).id, status: "STAGED" });
    await makeResult({ teamId: other.id, outcome: "AWARDED" });

    const response = await call("list", team.id, member);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual(
      [second, first].map((result) => ({
        resultId: result.id,
        roundId: result.roundId,
        outcome: result.outcome,
        awardTitle: null,
        extraAwards: [],
        councilComment: "Nhận xét riêng",
        medal: null,
        certificateAvailable: false,
        postChoice: null,
      })),
    );
  });

  it("trả 401 khi chưa đăng nhập và 404 chung với người ngoài hoặc đội không tồn tại", async () => {
    const { team, makeResult } = await setup();
    await makeResult();
    await expectProblem(await call("list", team.id), 401, "UNAUTHENTICATED");
    await expectProblem(await call("list", team.id, outsider), 404, "NOT_FOUND");
    await expectProblem(await call("list", randomUUID(), outsider), 404, "NOT_FOUND");
  });

  it("ẩn STAGED và loại kết quả tham chiếu vòng của cuộc thi khác", async () => {
    const { team, makeRound, makeResult } = await setup();
    await makeResult({ status: "STAGED" });
    const competition = await makeCompetition();
    await makeResult({ roundId: (await makeRound(1, competition.id)).id });
    await expectProblem(await call("list", team.id, member), 404, "RESULTS_NOT_PUBLISHED");
    await expectProblem(await call("list", team.id, outsider), 404, "NOT_FOUND");
  });

  it("dùng tư cách hiện tại, kể cả khi khác danh sách thành viên lúc công bố", async () => {
    const { team, makeResult } = await setup();
    await makeResult();
    await db.prisma.teamMember.createMany({
      data: [
        { userId: former.id, joinedAt: new Date("2027-01-01"), leftAt: new Date("2027-01-07") },
        { userId: recent.id, joinedAt: new Date("2027-01-07"), leftAt: null },
      ].map((membership) => ({
        ...membership,
        teamId: team.id,
        competitionId: team.competitionId,
        role: "MEMBER",
        universityId,
      })),
    });
    await expectProblem(await call("list", team.id, former), 404, "NOT_FOUND");
    expect((await call("list", team.id, recent)).status).toBe(200);
  });
});

describe("API-40 — lưu lựa chọn hậu cuộc thi", () => {
  it("trưởng nhóm lưu nội bộ đúng một lần, có audit và không tạo bài hoặc bí danh", async () => {
    const { team, makeResult } = await setup();
    const result = await makeResult();
    const response = await call("choose", team.id, leader, result.id);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ postChoice: "ARCHIVE_PRIVATE" });
    const refreshed = await call("list", team.id, member);
    expect(classifyTeam(refreshed.status, await refreshed.json())).toMatchObject({
      kind: "ready",
      results: [{ resultId: result.id, postChoice: "ARCHIVE_PRIVATE" }],
    });
    expect(await db.prisma.auditLog.findFirst({ where: { targetId: result.id } })).toMatchObject({
      actorId: leader.id,
      actorRole: "LEADER",
      action: choiceAction,
      beforeData: { postChoice: "NONE" },
      afterData: { postChoice: "ARCHIVE_PRIVATE" },
    });
    await expectProblem(await call("choose", team.id, leader, result.id), 409, "CONFLICT");
    expect(await (await call("list", team.id, member)).json()).toMatchObject([
      { resultId: result.id, postChoice: "ARCHIVE_PRIVATE" },
    ]);
    expect(await db.prisma.feedPost.count({ where: { competitionId: team.competitionId } })).toBe(
      0,
    );
    expect(
      await db.prisma.feedAlias.count({ where: { post: { competitionId: team.competitionId } } }),
    ).toBe(0);
  });

  it("từ chối thiếu CSRF, thành viên thường, đội khác, resultId khác đội và lựa chọn sai", async () => {
    const { team, other, makeResult } = await setup();
    const result = await makeResult();
    const otherResult = await makeResult({ teamId: other.id });
    await expectProblem(
      await call("choose", team.id, leader, result.id, "ARCHIVE_PRIVATE", false),
      403,
      "CSRF_INVALID",
    );
    await expectProblem(await call("choose", team.id, member, result.id), 403, "NOT_TEAM_LEADER");
    await expectProblem(await call("choose", team.id, outsider, result.id), 404, "NOT_FOUND");
    await expectProblem(await call("choose", team.id, leader, otherResult.id), 404, "NOT_FOUND");
    await expectProblem(
      await call("choose", team.id, leader, result.id, "NONE"),
      400,
      "VALIDATION_ERROR",
    );
  });

  it.each(["AWARDED", "ADVANCED"] as const)("%s đã công bố không có lựa chọn", async (outcome) => {
    const { team, makeResult } = await setup();
    const result = await makeResult({ outcome });
    await expectProblem(await call("choose", team.id, leader, result.id), 409, "CONFLICT");
  });

  it("kết quả STAGED trả về 404 chung", async () => {
    const { team, makeResult } = await setup();
    const result = await makeResult({ status: "STAGED" });
    await expectProblem(await call("choose", team.id, leader, result.id), 404, "NOT_FOUND");
  });

  it("Nội dung bị lọc không tiêu thụ lựa chọn", async () => {
    const { team, makeResult } = await setup();
    const result = await makeResult();
    await expectProblem(
      await call("choose", team.id, leader, result.id, "POST_TO_FEED", true, "Liên hệ 0912345678"),
      400,
      "CONTENT_FILTERED",
    );
    expect(await db.prisma.auditLog.count({ where: { targetId: result.id } })).toBe(0);
    expect(await db.prisma.feedPost.count({ where: { competitionId: team.competitionId } })).toBe(
      0,
    );
    expect(
      await db.prisma.feedAlias.count({ where: { post: { competitionId: team.competitionId } } }),
    ).toBe(0);
    expect((await call("choose", team.id, leader, result.id)).status).toBe(200);
  });

  it("Đăng đồng thời chỉ tạo một bài ẩn danh, một bí danh và một audit", async () => {
    const { team, makeResult } = await setup();
    const result = await makeResult();
    const post = () =>
      call("choose", team.id, leader, result.id, "POST_TO_FEED", true, "  Vườn thông minh  ");
    expect((await Promise.all([post(), post()])).map((r) => r.status).sort()).toEqual([200, 409]);
    const refreshed = await call("list", team.id, leader);
    expect(classifyTeam(refreshed.status, await refreshed.json())).toMatchObject({
      kind: "ready",
      results: [{ resultId: result.id, postChoice: "POST_TO_FEED" }],
    });
    expect(
      await db.prisma.feedPost.findMany({ where: { competitionId: team.competitionId } }),
    ).toMatchObject([
      { source: "ELIMINATED_TEAM", competitionId: team.competitionId, body: "Vườn thông minh" },
    ]);
    expect(
      await db.prisma.feedAlias.count({ where: { post: { competitionId: team.competitionId } } }),
    ).toBe(1);
    expect(await db.prisma.auditLog.count({ where: { targetId: result.id } })).toBe(1);
  });
  it("yêu cầu đồng thời chỉ ghi một lựa chọn và một audit", async () => {
    const { team, makeResult } = await setup();
    const result = await makeResult();
    const responses = await Promise.all([
      call("choose", team.id, leader, result.id),
      call("choose", team.id.toUpperCase(), leader, result.id),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await db.prisma.auditLog.count({ where: { targetId: result.id } })).toBe(1);
    expect(await db.prisma.feedPost.count({ where: { competitionId: team.competitionId } })).toBe(
      0,
    );
    expect(await verifyAuditLogIntegrity(db.prisma)).toMatchObject({ valid: true });
  });

  it("lỗi ghi audit hoàn tác lựa chọn và cho phép gửi lại", async () => {
    const { team, makeResult } = await setup();
    const result = await makeResult();
    await db.prisma.$executeRaw`ALTER TABLE audit_logs ADD CONSTRAINT t066_block_audit
      CHECK (action <> 'RESULT_POST_CHOICE_SET') NOT VALID`;
    try {
      await expectProblem(
        await call("choose", team.id, leader, result.id, "POST_TO_FEED", true, "Vườn thông minh"),
        500,
        "INTERNAL_ERROR",
      );
      expect(await db.prisma.feedPost.count({ where: { competitionId: team.competitionId } })).toBe(
        0,
      );
      expect(
        await db.prisma.feedAlias.count({ where: { post: { competitionId: team.competitionId } } }),
      ).toBe(0);
      expect(
        await db.prisma.competitionResult.findUnique({ where: { id: result.id } }),
      ).toMatchObject({
        postChoice: "NONE",
      });
      expect(await db.prisma.auditLog.count({ where: { targetId: result.id } })).toBe(0);
    } finally {
      await db.prisma.$executeRaw`ALTER TABLE audit_logs DROP CONSTRAINT t066_block_audit`;
    }
    expect((await call("choose", team.id, leader, result.id)).status).toBe(200);
  });
});

describe("API-41 — tải chứng nhận", () => {
  it("kết quả đạt giải chưa có certificateKey: 404 và certificateAvailable false", async () => {
    const { team, makeResult } = await setup();
    const result = await makeResult({ outcome: "AWARDED" });
    await expectProblem(await call("certificate", team.id, member, result.id), 404, "NOT_FOUND");
    expect(await (await call("list", team.id, member)).json()).toMatchObject([
      { resultId: result.id, certificateAvailable: false, awardTitle: "Giải Nhất" },
    ]);
  });

  it("từ chối STAGED, kết quả không đạt giải, người ngoài và resultId của đội khác trước khi đọc kho", async () => {
    const { team, other, makeRound, makeResult } = await setup();
    const certificateKey = "must-not-read.png";
    const staged = await makeResult({ status: "STAGED", outcome: "AWARDED", certificateKey });
    const eliminated = await makeResult({ roundId: (await makeRound(2)).id, certificateKey });
    const otherResult = await makeResult({ teamId: other.id, outcome: "AWARDED", certificateKey });
    const awarded = await makeResult({
      roundId: (await makeRound(3)).id,
      outcome: "AWARDED",
      certificateKey,
    });
    for (const result of [staged, eliminated, otherResult]) {
      await expectProblem(await call("certificate", team.id, member, result.id), 404, "NOT_FOUND");
    }
    await expectProblem(await call("certificate", team.id, outsider, awarded.id), 404, "NOT_FOUND");
  });

  // Fixture: upload một ảnh PNG vào bucket MinIO thử nghiệm.
  it.skipIf(!CERTIFICATE_FIXTURE_KEY)(
    "tải PNG riêng tư thật từ MinIO và báo certificateAvailable",
    async () => {
      const { team, makeResult } = await setup();
      const result = await makeResult({
        outcome: "AWARDED",
        certificateKey: CERTIFICATE_FIXTURE_KEY,
      });
      const response = await call("certificate", team.id, member, result.id);
      expect(response.status).toBe(200);
      expect(classifyCertificate(response.status, response.headers.get("content-type"))).toEqual({
        kind: "ready",
      });
      expect(Object.fromEntries(response.headers)).toMatchObject({
        "content-type": "image/png",
        "cache-control": "private, no-store",
        "content-disposition": 'attachment; filename="chung-nhan.png"',
        "x-content-type-options": "nosniff",
      });
      expect(response.headers.has("location")).toBe(false);
      expect(JSON.stringify(Object.fromEntries(response.headers))).not.toContain(
        CERTIFICATE_FIXTURE_KEY,
      );
      expect(new Uint8Array(await response.arrayBuffer()).slice(0, 8)).toEqual(
        Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
      );
      const responseBody = await (await call("list", team.id, member)).text();
      expect(responseBody).not.toContain(CERTIFICATE_FIXTURE_KEY);
      expect(JSON.parse(responseBody)).toMatchObject([
        { resultId: result.id, certificateAvailable: true },
      ]);
    },
  );

  it.skipIf(!CERTIFICATE_FIXTURE_KEY)(
    "khóa có trong DB nhưng đối tượng MinIO bị thiếu: 404 và certificateAvailable false",
    async () => {
      const { team, makeResult } = await setup();
      const certificateKey = `t066/missing-${randomUUID()}.png`;
      const result = await makeResult({ outcome: "AWARDED", certificateKey });
      const response = await call("certificate", team.id, member, result.id);
      expect(response.status).toBe(404);
      const text = await response.text();
      expect(text).not.toContain(certificateKey);
      expect(JSON.parse(text)).toMatchObject({ errorCode: "NOT_FOUND" });
      expect(await (await call("list", team.id, member)).json()).toMatchObject([
        { resultId: result.id, certificateAvailable: false },
      ]);
    },
  );
});
