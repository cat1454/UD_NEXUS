// Kiểm thử hồi quy issue #329: phân công Giám khảo (API-98) và mở chấm (API-87)
// khi bài dự thi ở trạng thái LINK_FIX_REQUIRED (trước và sau hạn sửa 24 giờ).
// Chạy trên PostgreSQL (schema cô lập), Redis, Web API và tiến trình Worker Outbox thật,
// dùng Fake LinkCheckTransport và đồng hồ giả lập. Tuyệt đối không tạo sẵn judgeAssignment bằng Prisma.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

import {
  CONSENT_POLICY_VERSION,
  SUBMISSION_LINK_FIX_WINDOW_MS,
  readRedisUrl,
  verifySubmissionLink,
  type DnsResolvedAddress,
  type LinkCheckTransport,
} from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import Redis from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { requirePrincipal, requireSession } from "@/lib/auth/guard";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { updateOrganizerRoundStatusEndpoint } from "@/lib/organizer/rounds/endpoints";
import { createUpdateOrganizerRoundStatusHandler } from "@/lib/organizer/rounds/handlers";
import {
  fixSubmissionLinkEndpoint,
  initRoundSubmissionEndpoint,
  saveSubmissionDraftEndpoint,
  submitSubmissionEndpoint,
} from "@/lib/submissions/endpoints";
import { createRedisSubmissionFieldLockStore } from "@/lib/submissions/field-locks";
import {
  createInitRoundSubmissionHandler,
  createSaveSubmissionDraftHandler,
  type SubmissionDeps,
} from "@/lib/submissions/handlers";
import { createFixSubmissionLinkHandler } from "@/lib/submissions/link-fix";
import { createSubmitSubmissionHandler } from "@/lib/submissions/submit-handlers";

import { createJudgeAssignmentsEndpoint } from "./assignment-write-endpoints";
import { createJudgeAssignmentsHandler } from "./assignment-write-handlers";
import { putJudgeConflictsEndpoint } from "./conflicts-endpoints";
import { createPutJudgeConflictsHandler } from "./conflicts-handlers";

const WEB_ORIGIN = "http://localhost:3000";
const REPO_ROOT = resolve(import.meta.dirname, "../../../..");
const WORKER_DIR = resolve(REPO_ROOT, "apps/worker");
const WORKER_RUNNER_PATH = resolve(WORKER_DIR, "src/testing/submission-link-outbox-runner.ts");
const DEFAULT_PUBLIC_DNS: readonly DnsResolvedAddress[] = [
  { address: "142.250.190.46", family: 4 },
];
const BASE_TIME = new Date("2027-02-01T08:00:00.000Z");
const ROUND_OPENS_AT = new Date("2027-02-01T00:00:00.000Z");
const SUBMISSION_DEADLINE = new Date("2027-02-01T08:15:00.000Z");
const JUDGING_DEADLINE = new Date("2027-02-05T10:00:00.000Z");

interface FakeHttpResponse {
  status: number;
  headers: Record<string, string>;
  bodyText: string;
  truncated: boolean;
}

const PUBLIC_OK_RESPONSE: FakeHttpResponse = {
  status: 200,
  headers: { "content-type": "text/html; charset=utf-8" },
  bodyText: "<html><title>Public</title><body>Accessible</body></html>",
  truncated: false,
};

const NOT_FOUND_RESPONSE: FakeHttpResponse = {
  status: 404,
  headers: { "content-type": "text/html; charset=utf-8" },
  bodyText: "<html><title>404</title><body>Not Found</body></html>",
  truncated: false,
};

function googlePrivateRedirect(url: string): FakeHttpResponse {
  return {
    status: 302,
    headers: {
      location: `https://accounts.google.com/ServiceLogin?continue=${encodeURIComponent(url)}`,
      "content-type": "text/html; charset=utf-8",
    },
    bodyText: "",
    truncated: false,
  };
}

class WorkerOutboxClient {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly lines: AsyncIterator<string>;
  private readonly stderrChunks: string[] = [];

  constructor(databaseUrl: string) {
    const requireFromWorker = createRequire(resolve(WORKER_DIR, "package.json"));
    const tsxEntry = requireFromWorker.resolve("tsx");
    this.child = spawn(
      process.execPath,
      ["--import", pathToFileURL(tsxEntry).href, WORKER_RUNNER_PATH],
      {
        cwd: WORKER_DIR,
        env: { ...process.env, DATABASE_URL: databaseUrl },
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    this.child.stderr.on("data", (chunk: Buffer) => {
      this.stderrChunks.push(chunk.toString("utf8"));
    });
    const rl = createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    this.lines = rl[Symbol.asyncIterator]();
  }

  async run(
    now: Date,
    responsesByUrl: Readonly<Record<string, FakeHttpResponse>>,
  ): Promise<{ processedCount: number; verifiedUrls: string[] }> {
    this.child.stdin.write(
      `${JSON.stringify({ nowIso: now.toISOString(), responsesByUrl })}\n`,
      "utf8",
    );
    const next = await this.lines.next();
    if (next.done) {
      throw new Error(
        `Worker outbox runner terminated unexpectedly.\nstderr:\n${this.stderrChunks.join("")}`,
      );
    }
    const parsed = JSON.parse(next.value) as
      { ok: true; processedCount: number; verifiedUrls: string[] } | { ok: false; error: string };
    if (!parsed.ok) {
      throw new Error(`Worker outbox runner failed: ${parsed.error}`);
    }
    return { processedCount: parsed.processedCount, verifiedUrls: parsed.verifiedUrls };
  }

  async close(): Promise<void> {
    if (this.child.exitCode !== null) return;
    this.child.stdin.end();
    await new Promise<void>((resolveClose) => {
      this.child.once("close", () => resolveClose());
    });
  }
}

function createClock(start: Date) {
  let ms = start.getTime();
  return {
    now: () => new Date(ms),
    set: (date: Date) => {
      ms = date.getTime();
    },
    advance: (deltaMs: number) => {
      ms += deltaMs;
    },
  };
}

function jsonRequest(
  method: string,
  path: string,
  token: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
) {
  return new Request(`${WEB_ORIGIN}${path}`, {
    method,
    headers: {
      cookie: `${SESSION_COOKIE}=${token}`,
      [CSRF_HEADER]: deriveCsrfToken(token),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...extraHeaders,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function expectError(response: Response, status: number, errorCode: string) {
  expect(response.status).toBe(status);
  const body = (await response.json()) as { errorCode: string; details?: Record<string, unknown> };
  expect(body.errorCode).toBe(errorCode);
  return body;
}

let db: IsolatedTestDatabase;
let factories: TestFactories;
let redis: Redis;
let worker: WorkerOutboxClient;
const submitRedisKeys = new Set<string>();

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_fix329_link_fix");
  factories = createTestFactories(db.prisma);
  redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 1 });
  expect(await redis.ping()).toBe("PONG");
  const workerUrl = new URL(process.env.DATABASE_URL!);
  workerUrl.searchParams.set("schema", db.schemaName);
  worker = new WorkerOutboxClient(workerUrl.toString());
}, 120_000);

beforeEach(async () => {
  if (submitRedisKeys.size > 0) {
    await redis.del(...submitRedisKeys);
    submitRedisKeys.clear();
  }
  await db.reset();
});

afterAll(async () => {
  if (submitRedisKeys.size > 0) {
    await redis.del(...submitRedisKeys);
    submitRedisKeys.clear();
  }
  await worker?.close();
  redis?.disconnect();
  await db?.drop();
});

interface JudgeAccount {
  id: string;
  token: string;
  invitationId: string;
}

async function createScenarioHarness() {
  const clock = createClock(BASE_TIME);
  const responsesByUrl: Record<string, FakeHttpResponse> = {};
  const transport: LinkCheckTransport = {
    resolveDns: () => Promise.resolve(DEFAULT_PUBLIC_DNS),
    request: ({ url }) => Promise.resolve(responsesByUrl[url] ?? NOT_FOUND_RESPONSE),
  };
  const verifyLink = (url: string) => verifySubmissionLink(url, transport, { now: clock.now });

  const organizer = await factories.user();
  const outsiderOrganizer = await factories.user();
  const leader = await factories.user();
  const member = await factories.user();
  const uniA = await factories.university();
  const uniB = await factories.university();
  const unit = await factories.organizerUnit({
    contactUserId: organizer.id,
    universityId: uniA.id,
  });
  const otherUnit = await factories.organizerUnit({
    contactUserId: outsiderOrganizer.id,
    universityId: uniB.id,
  });
  await db.prisma.organizerMember.createMany({
    data: [
      { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
      { organizerUnitId: otherUnit.id, userId: outsiderOrganizer.id, role: "LEAD" },
    ],
  });
  const competition = await factories.competition({
    organizerUnitId: unit.id,
    createdById: organizer.id,
    status: "PUBLISHED",
    minTeamSize: 2,
    maxTeamSize: 5,
    minUniversities: 2,
  });
  const round = await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      status: "OPEN",
      opensAt: ROUND_OPENS_AT,
      submissionDeadline: SUBMISSION_DEADLINE,
      judgingDeadline: JUDGING_DEADLINE,
    },
  });
  const otherRound = await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 2,
      name: "Vòng 2",
      status: "CLOSED",
      opensAt: ROUND_OPENS_AT,
      submissionDeadline: SUBMISSION_DEADLINE,
      judgingDeadline: JUDGING_DEADLINE,
    },
  });
  const team = await db.prisma.team.create({
    data: {
      competitionId: competition.id,
      name: "Đội Alpha",
      source: "DIRECT",
      status: "ELIGIBLE",
    },
  });
  await db.prisma.teamMember.createMany({
    data: [
      {
        competitionId: competition.id,
        teamId: team.id,
        userId: leader.id,
        universityId: uniA.id,
        role: "LEADER",
      },
      {
        competitionId: competition.id,
        teamId: team.id,
        userId: member.id,
        universityId: uniB.id,
        role: "MEMBER",
      },
    ],
  });

  const login = async (user: { id: string; systemRole: string }) => {
    const existingConsent = await db.prisma.consentRecord.findFirst({
      where: { userId: user.id, policyVersion: CONSENT_POLICY_VERSION },
      select: { id: true },
    });
    if (!existingConsent) {
      await factories.consentRecord({
        userId: user.id,
        policyVersion: CONSENT_POLICY_VERSION,
        grantedAt: clock.now(),
      });
    }
    const session = await createSession(db.prisma, {
      userId: user.id,
      systemRole: user.systemRole,
      userAgent: "vitest",
      now: clock.now(),
    });
    return session.token;
  };

  let organizerToken = await login(organizer);
  let outsiderOrganizerToken = await login(outsiderOrganizer);
  let leaderToken = await login(leader);
  const refreshSessions = async () => {
    organizerToken = await login(organizer);
    outsiderOrganizerToken = await login(outsiderOrganizer);
    leaderToken = await login(leader);
  };

  const putCoiRoute = apiRoute(
    putJudgeConflictsEndpoint,
    createPutJudgeConflictsHandler({
      prisma: () => db.prisma,
      now: clock.now,
      principal: async (client, request, now) =>
        (await requirePrincipal(client, request, now)).principal,
    }),
  );

  const inviteJudge = async (
    opts: {
      status?: "PENDING" | "ACCEPTED";
      declareCoi?: boolean;
      conflicts?: unknown[];
    } = {},
  ): Promise<JudgeAccount> => {
    const { status = "ACCEPTED", declareCoi = true, conflicts = [] } = opts;
    const judge = await factories.user();
    const token = await login(judge);
    const rawToken = randomBytes(32).toString("base64url");
    const invitation = await db.prisma.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId: competition.id,
        email: judge.email,
        tokenHash: createHash("sha256").update(rawToken).digest("hex"),
        createdAt: clock.now(),
        status,
        invitedById: organizer.id,
        acceptedById: status === "ACCEPTED" ? judge.id : null,
        acceptedAt: status === "ACCEPTED" ? clock.now() : null,
        expiresAt: new Date(clock.now().getTime() + 7 * 86_400_000),
      },
    });
    if (status === "ACCEPTED" && declareCoi) {
      const coiRes = await putCoiRoute(
        jsonRequest("PUT", `/api/v1/judge/competitions/${competition.id}/conflicts`, token, {
          conflicts,
        }),
        { params: Promise.resolve({ competitionId: competition.id }) },
      );
      expect(coiRes.status).toBe(200);
    }
    return { id: judge.id, token, invitationId: invitation.id };
  };

  const judge1 = await inviteJudge();
  const judge2 = await inviteJudge();

  const submissionDeps: SubmissionDeps = {
    prisma: () => db.prisma,
    now: clock.now,
    fieldLockStore: () => createRedisSubmissionFieldLockStore(redis),
  };
  const initRoute = apiRoute(
    initRoundSubmissionEndpoint,
    createInitRoundSubmissionHandler(submissionDeps),
  );
  const saveDraftRoute = apiRoute(
    saveSubmissionDraftEndpoint,
    createSaveSubmissionDraftHandler(submissionDeps),
  );
  const submitRoute = apiRoute(
    submitSubmissionEndpoint,
    createSubmitSubmissionHandler({
      prisma: () => db.prisma,
      redis: () => redis,
      now: clock.now,
      verifyLink,
    }),
  );
  const fixLinkRoute = apiRoute(
    fixSubmissionLinkEndpoint,
    createFixSubmissionLinkHandler({
      prisma: () => db.prisma,
      now: clock.now,
      verifyLink,
    }),
  );
  const roundStatusRoute = apiRoute(
    updateOrganizerRoundStatusEndpoint,
    createUpdateOrganizerRoundStatusHandler({ prisma: () => db.prisma, now: clock.now }),
  );
  const assignRoute = apiRoute(
    createJudgeAssignmentsEndpoint,
    createJudgeAssignmentsHandler({
      prisma: () => db.prisma,
      now: clock.now,
      session: requireSession,
    }),
  );

  // Nộp bài chính thức qua API-167 -> API-29 -> API-35 (dùng Redis thật để chống gửi trùng) kèm 1 tệp CLEAN.
  const deckUrl = `https://drive.google.com/file/d/deck-${randomUUID().slice(0, 8)}`;
  const repoUrl = `https://github.com/ud-nexus/repo-${randomUUID().slice(0, 8)}`;
  responsesByUrl[deckUrl] = PUBLIC_OK_RESPONSE;
  responsesByUrl[repoUrl] = PUBLIC_OK_RESPONSE;

  const initRes = await initRoute(
    jsonRequest("POST", `/api/v1/teams/${team.id}/rounds/${round.id}/submission`, leaderToken),
    { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
  );
  expect(initRes.status).toBe(201);
  const { submissionId, currentVersion } = (await initRes.json()) as {
    submissionId: string;
    currentVersion: number;
  };

  const cleanFile = await db.prisma.submissionFile.create({
    data: {
      submissionId,
      storageKey: `submissions/${submissionId}/spec.pdf`,
      originalName: "spec.pdf",
      mimeType: "application/pdf",
      sizeBytes: 2048n,
      sha256: createHash("sha256").update("clean pdf").digest("hex"),
      scanStatus: "CLEAN",
      uploadedById: leader.id,
    },
  });

  const saveRes = await saveDraftRoute(
    jsonRequest("PATCH", `/api/v1/submissions/${submissionId}/draft`, leaderToken, {
      baseVersion: currentVersion,
      fields: { problem: "Vấn đề kiểm thử #329", solution: "Giải pháp kiểm thử #329" },
      links: [
        { fieldKey: "deck", url: deckUrl },
        { fieldKey: "repo", url: repoUrl },
      ],
    }),
    { params: Promise.resolve({ submissionId }) },
  );
  expect(saveRes.status).toBe(200);
  const saved = (await saveRes.json()) as { version: number };

  const idempotencyKey = randomUUID();
  submitRedisKeys.add(
    `idem:${leader.id}:POST:/api/v1/submissions/${submissionId}/submit:${idempotencyKey.toLowerCase()}`,
  );
  const submitRes = await submitRoute(
    jsonRequest("POST", `/api/v1/submissions/${submissionId}/submit`, leaderToken, undefined, {
      "Idempotency-Key": idempotencyKey,
      "X-Submission-Version": String(saved.version),
    }),
    { params: Promise.resolve({ submissionId }) },
  );
  expect(submitRes.status).toBe(200);

  const deckLink = await db.prisma.submissionLink.findFirstOrThrow({
    where: { submissionId, fieldKey: "deck" },
  });

  // Đóng vòng bằng API-87 và để Worker chuyển bài sang LINK_FIX_REQUIRED trước khi phân công giám khảo.
  const closeAndRecheck = async () => {
    clock.set(new Date(SUBMISSION_DEADLINE.getTime() + 1_000));
    const closeRes = await roundStatusRoute(
      jsonRequest("PATCH", `/api/v1/organizer/rounds/${round.id}/status`, organizerToken, {
        status: "CLOSED",
      }),
      { params: Promise.resolve({ roundId: round.id }) },
    );
    expect(closeRes.status).toBe(200);
    responsesByUrl[deckUrl] = googlePrivateRedirect(deckUrl);
    const recheck = await worker.run(clock.now(), responsesByUrl);
    expect(recheck.processedCount).toBe(1);
    const sub = await db.prisma.submission.findUniqueOrThrow({ where: { id: submissionId } });
    expect(sub.status).toBe("LINK_FIX_REQUIRED");
    expect(sub.linkFixDeadline).toEqual(
      new Date(clock.now().getTime() + SUBMISSION_LINK_FIX_WINDOW_MS),
    );
    return sub;
  };

  const snapshotSubmission = async () => {
    const [submission, versions] = await Promise.all([
      db.prisma.submission.findUniqueOrThrow({ where: { id: submissionId } }),
      db.prisma.submissionVersion.findMany({
        where: { submissionId },
        orderBy: { versionNo: "asc" },
      }),
    ]);
    return {
      status: submission.status,
      submittedVersionNo: submission.submittedVersionNo,
      linkFixDeadline: submission.linkFixDeadline?.toISOString() ?? null,
      officialLinkCheck: submission.officialLinkCheck,
      versions: versions.map((v) => ({
        versionNo: v.versionNo,
        source: v.source,
        content: v.content,
      })),
    };
  };

  const assign = (
    mode: "AUTO" | "MANUAL",
    assignments: { submissionId: string; judgeIds: string[] }[],
    opts: { outsider?: boolean; roundId?: string } = {},
  ) =>
    assignRoute(
      jsonRequest(
        "POST",
        `/api/v1/organizer/rounds/${opts.roundId ?? round.id}/judge-assignments`,
        opts.outsider ? outsiderOrganizerToken : organizerToken,
        { mode, assignments },
      ),
      { params: Promise.resolve({ roundId: opts.roundId ?? round.id }) },
    );

  const updateRoundStatus = (status: "OPEN" | "CLOSED" | "JUDGING" | "DONE") =>
    roundStatusRoute(
      jsonRequest("PATCH", `/api/v1/organizer/rounds/${round.id}/status`, organizerToken, {
        status,
      }),
      { params: Promise.resolve({ roundId: round.id }) },
    );

  const fixLink = (linkId: string, url: string) =>
    fixLinkRoute(
      jsonRequest("PUT", `/api/v1/submissions/${submissionId}/links/${linkId}`, leaderToken, {
        url,
      }),
      { params: Promise.resolve({ submissionId, linkId }) },
    );

  return {
    clock,
    responsesByUrl,
    competition,
    round,
    otherRound,
    team,
    submissionId,
    deckLinkId: deckLink.id,
    deckUrl,
    repoUrl,
    cleanFile,
    organizer,
    organizerToken,
    outsiderOrganizerToken,
    refreshSessions,
    judge1,
    judge2,
    inviteJudge,
    closeAndRecheck,
    snapshotSubmission,
    assign,
    updateRoundStatus,
    fixLink,
  };
}

describe("Issue #329: API-98 và API-87 với bài LINK_FIX_REQUIRED", () => {
  it.each(["AUTO", "MANUAL"] as const)(
    "Kịch bản 1 (%s): phân công khi đang trong hạn sửa 24h, sửa liên kết qua API-36 rồi mở chấm API-87",
    async (mode) => {
      const h = await createScenarioHarness();
      const subAfterRecheck = await h.closeAndRecheck();
      const beforeAssign = await h.snapshotSubmission();

      // Trước khi sửa: chưa có phân công nào.
      expect(
        await db.prisma.judgeAssignment.count({ where: { submissionId: h.submissionId } }),
      ).toBe(0);

      const judgeIds = mode === "AUTO" ? [] : [h.judge1.id, h.judge2.id];
      const assignRes = await h.assign(mode, [{ submissionId: h.submissionId, judgeIds }]);
      expect(assignRes.status).toBe(201);
      const assignBody = (await assignRes.json()) as {
        data: { submissionId: string; judgeId: string; assignmentId: string; status: string }[];
      };
      expect(assignBody.data).toHaveLength(2);
      expect(new Set(assignBody.data.map((row) => row.judgeId))).toEqual(
        new Set([h.judge1.id, h.judge2.id]),
      );

      // Retry idempotent giữ nguyên 2 phân công.
      const retryRes = await h.assign(mode, [{ submissionId: h.submissionId, judgeIds }]);
      expect(retryRes.status).toBe(201);
      expect(
        await db.prisma.judgeAssignment.count({
          where: {
            submissionId: h.submissionId,
            status: { in: ["ASSIGNED", "IN_PROGRESS", "LOCKED"] },
          },
        }),
      ).toBe(2);

      // API-98 không được làm đổi trạng thái bài, linkFixDeadline, officialLinkCheck, phiên bản hay manifest.
      expect(await h.snapshotSubmission()).toEqual(beforeAssign);
      expect(subAfterRecheck.status).toBe("LINK_FIX_REQUIRED");

      // API-87 vẫn chặn mở chấm khi còn thời gian sửa và liên kết chưa được sửa.
      await expectError(await h.updateRoundStatus("JUDGING"), 409, "CONFLICT");

      // Trưởng nhóm sửa liên kết lỗi qua API-36.
      const fixedUrl = `https://drive.google.com/file/d/fixed-${randomUUID().slice(0, 8)}`;
      h.responsesByUrl[fixedUrl] = PUBLIC_OK_RESPONSE;
      const fixRes = await h.fixLink(h.deckLinkId, fixedUrl);
      expect(fixRes.status).toBe(200);
      expect(await fixRes.json()).toMatchObject({ status: "SUBMITTED", linkFixDeadline: null });

      // Mở chấm thành công: vòng -> JUDGING, bài -> UNDER_REVIEW.
      const openJudgingRes = await h.updateRoundStatus("JUDGING");
      expect(openJudgingRes.status).toBe(200);
      expect(await openJudgingRes.json()).toMatchObject({
        roundId: h.round.id,
        status: "JUDGING",
      });
      expect(
        await db.prisma.submission.findUniqueOrThrow({ where: { id: h.submissionId } }),
      ).toMatchObject({ status: "UNDER_REVIEW" });
    },
  );

  it.each(["AUTO", "MANUAL"] as const)(
    "Kịch bản 2 (%s): quá hạn 24h, Worker ghi expiredAt, phân công qua API-98 rồi mở chấm API-87",
    async (mode) => {
      const h = await createScenarioHarness();
      const subAfterRecheck = await h.closeAndRecheck();
      const deadline = subAfterRecheck.linkFixDeadline!;

      // Tiến đồng hồ vượt hạn 24h + 1ms nhưng chưa chạy Worker expiry -> API-87 vẫn chặn.
      h.clock.set(new Date(deadline.getTime() + 1));
      await h.refreshSessions();
      await expectError(await h.updateRoundStatus("JUDGING"), 409, "CONFLICT");

      // Chạy Worker ghi expiredAt; vẫn chưa phân công giám khảo -> API-87 trả 409 MIN_JUDGES_REQUIRED.
      const expiry = await worker.run(h.clock.now(), h.responsesByUrl);
      expect(expiry.processedCount).toBe(1);
      await expectError(await h.updateRoundStatus("JUDGING"), 409, "MIN_JUDGES_REQUIRED");

      const beforeAssign = await h.snapshotSubmission();
      expect(beforeAssign.status).toBe("LINK_FIX_REQUIRED");
      expect(beforeAssign.officialLinkCheck).toMatchObject({
        expiredAt: h.clock.now().toISOString(),
      });

      // Phân công giám khảo sau khi đã hết hạn và ghi expiredAt.
      const judgeIds = mode === "AUTO" ? [] : [h.judge1.id, h.judge2.id];
      const assignRes = await h.assign(mode, [{ submissionId: h.submissionId, judgeIds }]);
      expect(assignRes.status).toBe(201);
      expect(
        await db.prisma.judgeAssignment.count({
          where: {
            submissionId: h.submissionId,
            status: { in: ["ASSIGNED", "IN_PROGRESS", "LOCKED"] },
          },
        }),
      ).toBe(2);

      // API-98 không làm thay đổi trạng thái bài, linkFixDeadline, expiredAt, phiên bản hay manifest.
      expect(await h.snapshotSubmission()).toEqual(beforeAssign);

      // Đủ 2 giám khảo hợp lệ và đã có expiredAt -> API-87 mở chấm thành công trên phần còn truy cập được.
      const openJudgingRes = await h.updateRoundStatus("JUDGING");
      expect(openJudgingRes.status).toBe(200);
      expect(await openJudgingRes.json()).toMatchObject({
        roundId: h.round.id,
        status: "JUDGING",
      });
      const finalSubmission = await db.prisma.submission.findUniqueOrThrow({
        where: { id: h.submissionId },
      });
      expect(finalSubmission.status).toBe("UNDER_REVIEW");
      expect(finalSubmission.officialLinkCheck).toMatchObject({
        expiredAt: h.clock.now().toISOString(),
      });
    },
  );

  it("API-98 giữ nguyên các kiểm tra phạm vi, DRAFT, COI, cố vấn, FACULTY_REVIEW_PENDING, điều kiện giám khảo, hạn chấm và tối thiểu 2 người trên bài LINK_FIX_REQUIRED", async () => {
    const h = await createScenarioHarness();
    await h.closeAndRecheck();

    // 1. BTC ngoài phạm vi đơn vị tổ chức -> 404.
    await expectError(
      await h.assign("AUTO", [{ submissionId: h.submissionId, judgeIds: [] }], {
        outsider: true,
      }),
      404,
      "NOT_FOUND",
    );

    // 2. Bài không đúng vòng -> 404.
    await expectError(
      await h.assign("AUTO", [{ submissionId: h.submissionId, judgeIds: [] }], {
        roundId: h.otherRound.id,
      }),
      404,
      "NOT_FOUND",
    );

    // 3. Bài ở trạng thái DRAFT -> 404.
    const otherTeam = await db.prisma.team.create({
      data: { competitionId: h.competition.id, name: "Đội Draft", source: "DIRECT" },
    });
    const draftSubmission = await db.prisma.submission.create({
      data: { teamId: otherTeam.id, roundId: h.round.id, status: "DRAFT" },
    });
    await expectError(
      await h.assign("AUTO", [{ submissionId: draftSubmission.id, judgeIds: [] }]),
      404,
      "NOT_FOUND",
    );

    // 4. Giám khảo có COI trực tiếp -> 409 COI_CONFLICT.
    const coiJudge = await h.inviteJudge({
      conflicts: [{ teamId: h.team.id, kind: "SUPERVISOR", reason: "COI trực tiếp" }],
    });
    await expectError(
      await h.assign("MANUAL", [
        { submissionId: h.submissionId, judgeIds: [coiJudge.id, h.judge1.id] },
      ]),
      409,
      "COI_CONFLICT",
    );

    // 5. Giám khảo từng cố vấn đội -> 409 COI_CONFLICT.
    const mentorJudge = await h.inviteJudge();
    const slot = await db.prisma.mentorSlot.create({
      data: {
        competitionId: h.competition.id,
        mentorId: mentorJudge.id,
        startsAt: new Date(BASE_TIME.getTime() - 3_600_000),
        endsAt: BASE_TIME,
      },
    });
    await db.prisma.mentorBooking.create({
      data: {
        slotId: slot.id,
        teamId: h.team.id,
        roundId: h.round.id,
        bookedById: h.organizer.id,
        status: "DONE",
      },
    });
    await expectError(
      await h.assign("MANUAL", [
        { submissionId: h.submissionId, judgeIds: [mentorJudge.id, h.judge1.id] },
      ]),
      409,
      "COI_CONFLICT",
    );

    // 6. Giám khảo có FACULTY_REVIEW_PENDING -> 409 CONFLICT (details.reason = FACULTY_REVIEW_PENDING).
    const facultyPendingJudge = await h.inviteJudge({
      conflicts: [{ faculty: "Khoa CNTT", kind: "SAME_FACULTY", reason: "Khai báo theo khoa" }],
    });
    const pendingBody = await expectError(
      await h.assign("MANUAL", [
        { submissionId: h.submissionId, judgeIds: [facultyPendingJudge.id, h.judge1.id] },
      ]),
      409,
      "CONFLICT",
    );
    expect(pendingBody.details).toMatchObject({ reason: "FACULTY_REVIEW_PENDING" });

    // 7. Giám khảo chưa khai báo COI / chưa đủ điều kiện -> 409 CONFLICT.
    const undeclaredJudge = await h.inviteJudge({ declareCoi: false });
    await expectError(
      await h.assign("MANUAL", [
        { submissionId: h.submissionId, judgeIds: [undeclaredJudge.id, h.judge1.id] },
      ]),
      409,
      "CONFLICT",
    );

    // 8. Thiếu tối thiểu 2 giám khảo hợp lệ -> 409 MIN_JUDGES_REQUIRED (và rollback toàn bộ).
    await expectError(
      await h.assign("MANUAL", [{ submissionId: h.submissionId, judgeIds: [h.judge1.id] }]),
      409,
      "MIN_JUDGES_REQUIRED",
    );
    expect(await db.prisma.judgeAssignment.count({ where: { submissionId: h.submissionId } })).toBe(
      0,
    );

    // 9. Đã hết hạn chấm -> 409 CONFLICT.
    h.clock.set(new Date(JUDGING_DEADLINE.getTime() + 1));
    await h.refreshSessions();
    await expectError(
      await h.assign("AUTO", [{ submissionId: h.submissionId, judgeIds: [] }]),
      409,
      "CONFLICT",
    );
    expect(await db.prisma.judgeAssignment.count({ where: { submissionId: h.submissionId } })).toBe(
      0,
    );
  });
});
