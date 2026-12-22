// E2E toàn luồng T-090 (#90): kiểm tra liên kết T-057, soạn & nộp nhiều phiên bản (T-055/T-058),
// đóng vòng & mở chấm qua API-87 (T-060), kiểm tra lại liên kết qua Worker Outbox và cửa sổ 24 giờ (T-088).
// Chạy trên PostgreSQL 17 (schema cô lập) + Redis 8 + đồng hồ giả lập + Fake LinkCheckTransport.
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import {
  CONSENT_POLICY_VERSION,
  SUBMISSION_LINK_FIX_EXPIRE_EVENT,
  SUBMISSION_LINK_FIX_WINDOW_MS,
  SUBMISSION_LINK_RECHECK_EVENT,
  readRedisUrl,
  submissionFieldLockKey,
  submissionFieldLocksIndexKey,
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
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { writeReviewEndpoint } from "@/lib/organizer/review-endpoints";
import { reviewHandlers } from "@/lib/organizer/review-handlers";
import { updateOrganizerRoundStatusEndpoint } from "@/lib/organizer/rounds/endpoints";
import { createUpdateOrganizerRoundStatusHandler } from "@/lib/organizer/rounds/handlers";

import {
  fixSubmissionLinkEndpoint,
  initRoundSubmissionEndpoint,
  listSubmissionVersionsEndpoint,
  openRoundSubmissionEndpoint,
  preflightSubmissionEndpoint,
  restoreSubmissionVersionEndpoint,
  saveSubmissionDraftEndpoint,
  submitSubmissionEndpoint,
} from "./endpoints";
import { createRedisSubmissionFieldLockStore } from "./field-locks";
import {
  createInitRoundSubmissionHandler,
  createListSubmissionVersionsHandler,
  createOpenRoundSubmissionHandler,
  createRestoreSubmissionVersionHandler,
  createSaveSubmissionDraftHandler,
  type SubmissionDeps,
} from "./handlers";
import { createFixSubmissionLinkHandler } from "./link-fix";
import { createPreflightSubmissionHandler, createSubmitSubmissionHandler } from "./submit-handlers";

const WEB_ORIGIN = "http://localhost:3000";
const INITIAL_TIME = "2027-02-01T08:00:00.000Z";
const ROUND_OPENS_AT = new Date("2027-01-20T00:00:00.000Z");
const ROUND_DEADLINE = new Date("2027-02-05T12:00:00.000Z");
const LONG_SESSION_EXP = new Date("2027-03-01T00:00:00.000Z");

const workerDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../worker");
const tsxCliPath = path.join(workerDir, "node_modules/tsx/dist/cli.mjs");
const workerRunnerPath = path.join(workerDir, "src/testing/run-submission-link-outbox.ts");

interface FakeHttpResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly bodyText: string;
  readonly truncated: boolean;
}
interface WorkerOutboxRunResult {
  readonly processedCount: number;
  readonly verifiedUrls: readonly string[];
}
interface ActorAuth {
  readonly cookie: string;
  readonly headers: Record<string, string>;
}
interface SubmissionDetailBody {
  readonly status: string;
  readonly fields: Record<string, string>;
  readonly links: { fieldKey: string; url: string }[];
  readonly linkFixDeadline: string | null;
  readonly linkFixLinks?: { linkId: string; fieldKey: string; checkStatus: string }[];
}
interface OfficialManifest {
  readonly fields: Record<string, string>;
  readonly linksSnapshot: { linkId: string; fieldKey: string; url: string }[];
  readonly filesSnapshot: {
    fileId: string;
    objectKey: string;
    sha256: string;
    originalName: string;
  }[];
}

const htmlResponse = (status: number, bodyText: string): FakeHttpResponse => ({
  status,
  headers: { "content-type": "text/html; charset=utf-8" },
  bodyText,
  truncated: false,
});
const PUBLIC_HTML_RESPONSE = htmlResponse(
  200,
  "<html><title>Tài liệu công khai</title><body>Public OK</body></html>",
);
const NOT_FOUND_RESPONSE = htmlResponse(
  404,
  "<html><title>404</title><body>Not Found</body></html>",
);
const DEFAULT_PUBLIC_DNS: readonly DnsResolvedAddress[] = [
  { address: "142.250.190.46", family: 4 },
];
const redirectTo = (location: string): FakeHttpResponse => ({
  status: 302,
  headers: { location },
  bodyText: "",
  truncated: false,
});
const googlePrivateRedirect = (targetUrl: string) =>
  redirectTo(`https://accounts.google.com/ServiceLogin?continue=${encodeURIComponent(targetUrl)}`);

let db: IsolatedTestDatabase;
let factories: TestFactories;
let redis: Redis;
let workerClient: ReturnType<typeof startWorkerOutboxClient>;
let fixtureCounter = 0;
const trackedSubmissionIds = new Set<string>();
const trackedRedisKeys = new Set<string>();
const trackedFieldKeys = ["problem", "solution", "summary", "deck", "repo", "demo"];

function schemaDatabaseUrl(schemaName: string): string {
  if (!process.env.DATABASE_URL) throw new Error("Thiếu DATABASE_URL cho E2E T-090.");
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("schema", schemaName);
  return url.toString();
}

async function cleanupRedis(): Promise<void> {
  const keys = [...trackedRedisKeys];
  for (const id of trackedSubmissionIds) {
    keys.push(submissionFieldLocksIndexKey(id));
    for (const fieldKey of trackedFieldKeys) keys.push(submissionFieldLockKey(id, fieldKey));
  }
  trackedRedisKeys.clear();
  trackedSubmissionIds.clear();
  if (keys.length > 0) await redis.del(...keys);
}

/**
 * Chạy tiến trình Worker thật (`outboxPoll` + `submissionLinkRecheckHandlers`) trên cùng schema cô lập
 * qua NDJSON stdin/stdout, giữ ranh giới không import chéo giữa `apps/web` và `apps/worker`.
 */
function startWorkerOutboxClient(schemaName: string) {
  const child = spawn(process.execPath, [tsxCliPath, workerRunnerPath], {
    cwd: workerDir,
    env: { ...process.env, NODE_ENV: "test", DATABASE_URL: schemaDatabaseUrl(schemaName) },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });

  const pending: { resolve: (v: WorkerOutboxRunResult) => void; reject: (e: Error) => void }[] = [];
  const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
  rl.on("line", (line) => {
    const waiter = pending.shift();
    if (!waiter) return;
    try {
      const parsed = JSON.parse(line) as
        ({ ok: true } & WorkerOutboxRunResult) | { ok: false; error: string };
      if (!parsed.ok) waiter.reject(new Error(`Worker outbox runner lỗi: ${parsed.error}`));
      else
        waiter.resolve({
          processedCount: parsed.processedCount,
          verifiedUrls: parsed.verifiedUrls,
        });
    } catch (error) {
      waiter.reject(new Error(`Phản hồi JSON không hợp lệ từ Worker runner: ${String(error)}`));
    }
  });
  const closed = new Promise<void>((resolve) => {
    child.on("close", (code) => {
      rl.close();
      while (pending.length > 0) {
        pending
          .shift()
          ?.reject(new Error(`Worker runner dừng sớm (mã ${String(code)}): ${stderr.trim()}`));
      }
      resolve();
    });
  });
  child.on("error", (error) => {
    while (pending.length > 0) pending.shift()?.reject(error);
  });

  return {
    run: (input: {
      readonly now: Date;
      readonly dnsByHost: Readonly<Record<string, readonly DnsResolvedAddress[]>>;
      readonly responsesByUrl: Readonly<Record<string, FakeHttpResponse>>;
    }) =>
      new Promise<WorkerOutboxRunResult>((resolve, reject) => {
        pending.push({ resolve, reject });
        child.stdin.write(
          `${JSON.stringify({ nowIso: input.now.toISOString(), dnsByHost: input.dnsByHost, responsesByUrl: input.responsesByUrl })}\n`,
        );
      }),
    async close() {
      child.stdin.end();
      await closed;
    },
  };
}

async function expectJson<T>(response: Response, status: number): Promise<T> {
  expect(response.status).toBe(status);
  return (await response.json()) as T;
}

async function expectApiError(response: Response, status: number, errorCode: string) {
  const body = await expectJson<{ errorCode: string; details?: unknown }>(response, status);
  expect(body.errorCode).toBe(errorCode);
  return body;
}

async function loginAs(user: { id: string; systemRole: string }, now: Date): Promise<ActorAuth> {
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t090-e2e",
    now,
  });
  const cookie = `${SESSION_COOKIE}=${session.token}`;
  return {
    cookie,
    headers: {
      cookie,
      [CSRF_HEADER]: deriveCsrfToken(session.token),
      "content-type": "application/json",
    },
  };
}

async function createE2EHarness() {
  fixtureCounter += 1;
  let currentMs = Date.parse(INITIAL_TIME);
  const clock = {
    now: () => new Date(currentMs),
    set: (next: Date) => {
      currentMs = next.getTime();
    },
    advance: (ms: number) => {
      currentMs += ms;
    },
  };

  const dnsByHost: Record<string, readonly DnsResolvedAddress[]> = {};
  const responsesByUrl: Record<string, FakeHttpResponse> = {};
  const verifiedRequests: string[] = [];
  const transport: LinkCheckTransport = {
    resolveDns: (hostname) =>
      Promise.resolve(dnsByHost[hostname.toLowerCase()] ?? DEFAULT_PUBLIC_DNS),
    request: ({ url }) => {
      verifiedRequests.push(url);
      return Promise.resolve(responsesByUrl[url] ?? NOT_FOUND_RESPONSE);
    },
  };

  const [uniA, uniB] = await Promise.all([factories.university(), factories.university()]);
  const createUser = (
    name: string,
    universityId: string,
    systemRole: "STUDENT" | "STAFF" = "STUDENT",
  ) =>
    factories.user({
      systemRole,
      fullName: `${name} ${fixtureCounter}`,
      universityId,
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: clock.now(),
    });
  const [organizer, leader, member, formerMember, outsider] = await Promise.all([
    createUser("BTC E2E", uniA.id, "STAFF"),
    createUser("Trưởng Nhóm E2E", uniA.id),
    createUser("Thành Viên E2E", uniB.id),
    createUser("Cựu Thành Viên E2E", uniB.id),
    createUser("Người Ngoài E2E", uniB.id),
  ]);

  await factories.consentRecord({
    userId: organizer.id,
    purpose: "CORE_PROCESSING",
    policyVersion: CONSENT_POLICY_VERSION,
    grantedAt: clock.now(),
  });
  const unit = await factories.organizerUnit({
    universityId: uniA.id,
    contactUserId: organizer.id,
    status: "APPROVED",
  });
  await db.prisma.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
  });
  const competition = await factories.competition({
    organizerUnitId: unit.id,
    createdById: organizer.id,
    status: "PUBLISHED",
    registrationDeadline: new Date("2027-02-04T00:00:00.000Z"),
    minTeamSize: 2,
    maxTeamSize: 4,
    minUniversities: 2,
  });
  const round = await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng Sơ loại",
      status: "OPEN",
      opensAt: ROUND_OPENS_AT,
      submissionDeadline: ROUND_DEADLINE,
    },
  });
  const team = await db.prisma.team.create({
    data: {
      competitionId: competition.id,
      name: `Đội T090 #${fixtureCounter}`,
      status: "ELIGIBLE",
      source: "DIRECT",
    },
  });
  await db.prisma.teamMember.createMany({
    data: [
      {
        teamId: team.id,
        competitionId: competition.id,
        userId: leader.id,
        universityId: uniA.id,
        role: "LEADER",
      },
      {
        teamId: team.id,
        competitionId: competition.id,
        userId: member.id,
        universityId: uniB.id,
        role: "MEMBER",
      },
      {
        teamId: team.id,
        competitionId: competition.id,
        userId: formerMember.id,
        universityId: uniB.id,
        role: "MEMBER",
        leftAt: new Date(clock.now().getTime() - 60_000),
      },
    ],
  });

  const [organizerAuth, leaderAuth, memberAuth, outsiderAuth] = await Promise.all([
    loginAs(organizer, clock.now()),
    loginAs(leader, clock.now()),
    loginAs(member, clock.now()),
    loginAs(outsider, clock.now()),
  ]);
  await db.prisma.authSession.updateMany({
    where: { userId: { in: [organizer.id, leader.id, member.id, outsider.id] } },
    data: { expiresAt: LONG_SESSION_EXP, absoluteExpiresAt: new Date("2027-03-02T00:00:00.000Z") },
  });

  const lockStore = createRedisSubmissionFieldLockStore(redis);
  const subDeps: SubmissionDeps = {
    prisma: () => db.prisma,
    now: clock.now,
    fieldLockStore: () => lockStore,
  };
  const submitDeps = {
    prisma: () => db.prisma,
    now: clock.now,
    verifyLink: (url: string) => verifySubmissionLink(url, transport, { now: clock.now }),
    redis: () => redis,
  };
  const routes = {
    openSubmission: apiRoute(
      openRoundSubmissionEndpoint,
      createOpenRoundSubmissionHandler(subDeps),
    ),
    initSubmission: apiRoute(
      initRoundSubmissionEndpoint,
      createInitRoundSubmissionHandler(subDeps),
    ),
    saveDraft: apiRoute(saveSubmissionDraftEndpoint, createSaveSubmissionDraftHandler(subDeps)),
    listVersions: apiRoute(
      listSubmissionVersionsEndpoint,
      createListSubmissionVersionsHandler(subDeps),
    ),
    restoreVersion: apiRoute(
      restoreSubmissionVersionEndpoint,
      createRestoreSubmissionVersionHandler(subDeps),
    ),
    preflight: apiRoute(preflightSubmissionEndpoint, createPreflightSubmissionHandler(submitDeps)),
    submit: apiRoute(submitSubmissionEndpoint, createSubmitSubmissionHandler(submitDeps)),
    fixLink: apiRoute(fixSubmissionLinkEndpoint, createFixSubmissionLinkHandler(submitDeps)),
    updateRoundStatus: apiRoute(
      updateOrganizerRoundStatusEndpoint,
      createUpdateOrganizerRoundStatusHandler({ prisma: () => db.prisma, now: clock.now }),
    ),
    review: apiRoute(writeReviewEndpoint, reviewHandlers(() => db.prisma, clock.now).put),
  };
  const req = (method: string, pathname: string, headers: Record<string, string>, body?: unknown) =>
    new Request(`${WEB_ORIGIN}${pathname}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const saveDraft = (
    submissionId: string,
    payload: {
      baseVersion: number;
      fields: Record<string, string>;
      links?: { fieldKey: string; url: string }[];
      source?: "AUTOSAVE" | "MANUAL";
    },
    auth = leaderAuth,
  ) =>
    routes.saveDraft(
      req("PATCH", `/api/v1/submissions/${submissionId}/draft`, auth.headers, payload),
      {
        params: Promise.resolve({ submissionId }),
      },
    );

  const submit = (
    submissionId: string,
    expectedVersion: number,
    auth = leaderAuth,
    idempotencyKey: string = randomUUID(),
  ) => {
    for (const actor of [leader, member, outsider]) {
      trackedRedisKeys.add(
        `idem:${actor.id}:POST:/api/v1/submissions/${submissionId}/submit:${idempotencyKey.toLowerCase()}`,
      );
    }
    return routes.submit(
      req("POST", `/api/v1/submissions/${submissionId}/submit`, {
        ...auth.headers,
        "Idempotency-Key": idempotencyKey,
        "X-Submission-Version": String(expectedVersion),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
  };

  return {
    clock,
    dnsByHost,
    responsesByUrl,
    verifiedRequests,
    round,
    leader,
    member,
    leaderAuth,
    memberAuth,
    outsiderAuth,
    setPublicUrls(...urls: string[]) {
      for (const url of urls) responsesByUrl[url] = PUBLIC_HTML_RESPONSE;
    },
    async initWithCleanFile(originalName: string, shaChar: string) {
      const res = await routes.initSubmission(
        req("POST", `/api/v1/teams/${team.id}/rounds/${round.id}/submission`, leaderAuth.headers),
        { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
      );
      const { submissionId } = await expectJson<{ submissionId: string }>(res, 201);
      trackedSubmissionIds.add(submissionId);
      const file = await db.prisma.submissionFile.create({
        data: {
          submissionId,
          storageKey: `submissions/${submissionId}/${originalName}`,
          originalName,
          mimeType: "application/pdf",
          sizeBytes: 4096n,
          sha256: shaChar.repeat(64),
          scanStatus: "CLEAN",
          uploadedById: leader.id,
        },
      });
      return { submissionId, file };
    },
    async attachEligibleJudges(submissionId: string) {
      for (const label of ["GK 1", "GK 2"]) {
        const judge = await createUser(label, uniA.id, "STAFF");
        await db.prisma.invitation.create({
          data: {
            kind: "JUDGE",
            competitionId: competition.id,
            email: judge.email,
            tokenHash: createHash("sha256").update(randomUUID()).digest("hex"),
            status: "ACCEPTED",
            expiresAt: LONG_SESSION_EXP,
            invitedById: organizer.id,
            acceptedById: judge.id,
            acceptedAt: clock.now(),
            coiDeclaredAt: clock.now(),
          },
        });
        await db.prisma.judgeAssignment.create({
          data: {
            competitionId: competition.id,
            roundId: round.id,
            submissionId,
            judgeId: judge.id,
            status: "ASSIGNED",
            assignedById: organizer.id,
          },
        });
      }
    },
    readSubmission: (id: string) => db.prisma.submission.findUniqueOrThrow({ where: { id } }),
    readVersion: (submissionId: string, versionNo: number) =>
      db.prisma.submissionVersion.findUniqueOrThrow({
        where: { submissionId_versionNo: { submissionId, versionNo } },
      }),
    getDetail: async (auth = leaderAuth) =>
      expectJson<SubmissionDetailBody>(
        await routes.openSubmission(
          req("GET", `/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
            cookie: auth.cookie,
          }),
          { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
        ),
        200,
      ),
    saveDraft,
    saveDraftOk: async (
      submissionId: string,
      payload: Parameters<typeof saveDraft>[1],
      auth = leaderAuth,
    ) => expectJson<{ version: number }>(await saveDraft(submissionId, payload, auth), 200),
    restoreVersion: (submissionId: string, version: number, auth = memberAuth) =>
      routes.restoreVersion(
        req(
          "POST",
          `/api/v1/submissions/${submissionId}/versions/${version}/restore`,
          auth.headers,
        ),
        { params: Promise.resolve({ submissionId, version: String(version) }) },
      ),
    preflight: (submissionId: string, auth = leaderAuth) =>
      routes.preflight(req("POST", `/api/v1/submissions/${submissionId}/preflight`, auth.headers), {
        params: Promise.resolve({ submissionId }),
      }),
    submit,
    submitOk: async (
      submissionId: string,
      expectedVersion: number,
      auth = leaderAuth,
      key?: string,
    ) =>
      expectJson<{ status: string; submittedVersion: number; submittedAt: string }>(
        await submit(submissionId, expectedVersion, auth, key),
        200,
      ),
    fixLink: (
      submissionId: string,
      linkId: string,
      body: Record<string, unknown>,
      auth = leaderAuth,
    ) =>
      routes.fixLink(
        req("PUT", `/api/v1/submissions/${submissionId}/links/${linkId}`, auth.headers, body),
        {
          params: Promise.resolve({ submissionId, linkId }),
        },
      ),
    review: (submissionId: string, body: { version: number; verdict: "OK" | "NEEDS_ATTENTION" }) =>
      routes.review(
        req("PUT", `/api/v1/organizer/submissions/${submissionId}/review`, organizerAuth.headers, {
          ...body,
          note: "Rà soát",
        }),
        { params: Promise.resolve({ submissionId }) },
      ),
    updateRoundStatus: (status: "OPEN" | "CLOSED" | "JUDGING" | "DONE", auth = organizerAuth) =>
      routes.updateRoundStatus(
        req("PATCH", `/api/v1/organizer/rounds/${round.id}/status`, auth.headers, { status }),
        { params: Promise.resolve({ roundId: round.id }) },
      ),
    async expectVersionHistory(
      submissionId: string,
      expected: readonly { version: number; source: string }[],
      auth = leaderAuth,
    ) {
      const payload = await expectJson<{
        data: { version: number; source: string }[];
        meta: { total: number };
      }>(
        await routes.listVersions(
          req("GET", `/api/v1/submissions/${submissionId}/versions?page=1&size=20`, {
            cookie: auth.cookie,
          }),
          { params: Promise.resolve({ submissionId }) },
        ),
        200,
      );
      expect(payload.meta.total).toBe(expected.length);
      expect(payload.data.map(({ version, source }) => ({ version, source }))).toEqual(expected);
    },
    runWorkerOutbox: () => workerClient.run({ now: clock.now(), dnsByHost, responsesByUrl }),
  };
}

beforeAll(async () => {
  db = await createIsolatedTestDatabase("e2e_t090");
  factories = createTestFactories(db.prisma);
  redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 1 });
  workerClient = startWorkerOutboxClient(db.schemaName);
}, 120_000);

beforeEach(async () => {
  await db.reset();
  await cleanupRedis();
});

afterAll(async () => {
  await workerClient?.close();
  await cleanupRedis();
  await redis?.quit();
  await db?.drop();
});

describe("T-096: chụp kết luận rà soát của lần nộp đầu tiên", () => {
  const repoUrl = "https://github.com/ud-nexus/t096-repo";
  const deckUrl = "https://drive.google.com/file/d/t096-deck/view";
  const draft = (baseVersion: number, problem: string) => ({
    baseVersion,
    source: "MANUAL" as const,
    fields: { problem, solution: "Giải pháp" },
    links: [
      { fieldKey: "repo", url: repoUrl },
      { fieldKey: "deck", url: deckUrl },
    ],
  });

  it("lưu nháp → nộp → rà soát: ghi SNAPSHOTTED dù bản nộp đầu tiên không phải số 1", async () => {
    const h = await createE2EHarness();
    const { submissionId } = await h.initWithCleanFile("t096-first.pdf", "c");
    h.setPublicUrls(repoUrl, deckUrl);
    await h.saveDraftOk(submissionId, draft(0, "Bản nháp"));
    const { submittedVersion } = await h.submitOk(submissionId, 1);
    expect(submittedVersion).toBe(2);

    const response = await h.review(submissionId, { version: submittedVersion, verdict: "OK" });

    expect(response.status).toBe(200);
    expect(await h.readSubmission(submissionId)).toMatchObject({
      firstReviewSnapshotStatus: "SNAPSHOTTED",
      firstReviewVerdict: "OK",
      firstReviewAt: h.clock.now(),
    });
  });

  it("nộp → nộp lại → rà soát lần đầu: ghi UNOBSERVABLE và không suy ra kết luận", async () => {
    const h = await createE2EHarness();
    const { submissionId } = await h.initWithCleanFile("t096-resubmit.pdf", "d");
    h.setPublicUrls(repoUrl, deckUrl);
    await h.saveDraftOk(submissionId, draft(0, "Bản nộp đầu"));
    await h.submitOk(submissionId, 1);
    h.clock.advance(5 * 60_000);
    await h.saveDraftOk(submissionId, draft(1, "Bản nộp lại"));
    const { submittedVersion } = await h.submitOk(submissionId, 3);
    expect(submittedVersion).toBe(4);

    const response = await h.review(submissionId, { version: submittedVersion, verdict: "OK" });

    expect(response.status).toBe(200);
    expect(await h.readSubmission(submissionId)).toMatchObject({
      reviewVerdict: "OK",
      firstReviewSnapshotStatus: "UNOBSERVABLE",
      firstReviewVerdict: null,
      firstReviewAt: h.clock.now(),
    });
  });
});

describe("T-090 E2E: kiểm tra liên kết, nộp nhiều phiên bản, sửa đường dẫn 24 giờ", () => {
  it("kiểm tra liên kết hợp lệ và không hợp lệ (SSRF, domain ngoài danh sách, Drive riêng tư) trước khi nộp", async () => {
    const h = await createE2EHarness();
    const { submissionId } = await h.initWithCleanFile("proposal.pdf", "a");

    const publicGithubUrl = "https://github.com/ud-nexus/smart-campus";
    const privateDriveUrl = "https://drive.google.com/file/d/private-slide/view";
    const disallowedUrl = "https://evil.example/untrusted-slide";
    const ssrfFigmaUrl = "https://figma.com/file/ssrf-metadata-test";

    h.setPublicUrls(publicGithubUrl);
    h.responsesByUrl[privateDriveUrl] = googlePrivateRedirect(privateDriveUrl);
    h.dnsByHost["figma.com"] = [{ address: "169.254.169.254", family: 4 }];

    expect(
      await h.saveDraftOk(submissionId, {
        baseVersion: 0,
        source: "MANUAL",
        fields: { problem: "Bài toán giao thông thông minh", solution: "Cảm biến IoT + AI" },
        links: [
          { fieldKey: "repo", url: publicGithubUrl },
          { fieldKey: "deck", url: privateDriveUrl },
          { fieldKey: "extra", url: disallowedUrl },
          { fieldKey: "demo", url: ssrfFigmaUrl },
        ],
      }),
    ).toEqual({ version: 1 });

    // API-34: báo đúng từng liên kết hợp lệ và không hợp lệ, chặn nộp chính thức.
    const preflightFail = await expectJson<{
      passed: boolean;
      checkedVersion: number;
      checks: { key: string; ok: boolean; severity: string }[];
    }>(await h.preflight(submissionId, h.memberAuth), 200);
    expect(preflightFail.passed).toBe(false);
    expect(preflightFail.checkedVersion).toBe(1);
    expect(preflightFail.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "TEAM_SIZE", ok: true, severity: "BLOCKING" }),
        expect.objectContaining({ key: "INTER_SCHOOL", ok: true, severity: "BLOCKING" }),
        expect.objectContaining({ key: "FILE_FORMAT", ok: true, severity: "BLOCKING" }),
        expect.objectContaining({ key: "LINK_PUBLIC", ok: false, severity: "BLOCKING" }),
      ]),
    );

    const byField = new Map(
      (await db.prisma.submissionLink.findMany({ where: { submissionId } })).map((row) => [
        row.fieldKey,
        row,
      ]),
    );
    expect(byField.get("repo")).toMatchObject({
      checkStatus: "PUBLIC_OK",
      failureReason: null,
      checkedAt: h.clock.now(),
    });
    expect(byField.get("deck")).toMatchObject({
      checkStatus: "PRIVATE",
      failureReason: "GOOGLE_LOGIN_REQUIRED",
      checkedAt: h.clock.now(),
    });
    expect(byField.get("extra")).toMatchObject({
      checkStatus: "BLOCKED_DOMAIN",
      failureReason: "DOMAIN_NOT_ALLOWED",
    });
    expect(byField.get("demo")).toMatchObject({
      checkStatus: "BLOCKED_DOMAIN",
      failureReason: "SSRF_IP_BLOCKED",
    });
    expect(h.verifiedRequests).not.toContain(disallowedUrl);
    expect(h.verifiedRequests).not.toContain(ssrfFigmaUrl);

    await expectApiError(await h.submit(submissionId, 1), 409, "PREFLIGHT_FAILED");
    expect(
      await db.prisma.submissionVersion.count({ where: { submissionId, source: "OFFICIAL" } }),
    ).toBe(0);

    // Thay bằng liên kết công khai hợp lệ (gồm cả 1 hop redirect hợp lệ trong allowlist).
    const redirectDriveUrl = "https://drive.google.com/file/d/public-slide/view";
    const redirectTargetDocsUrl = "https://docs.google.com/presentation/d/public-slide/edit";
    const publicFigmaUrl = "https://www.figma.com/file/public-prototype";
    h.responsesByUrl[redirectDriveUrl] = redirectTo(redirectTargetDocsUrl);
    h.setPublicUrls(redirectTargetDocsUrl, publicFigmaUrl);

    h.clock.advance(60_000);
    expect(
      await h.saveDraftOk(submissionId, {
        baseVersion: 1,
        source: "MANUAL",
        fields: { problem: "Bài toán giao thông thông minh", solution: "Cảm biến IoT + AI" },
        links: [
          { fieldKey: "repo", url: publicGithubUrl },
          { fieldKey: "deck", url: redirectDriveUrl },
          { fieldKey: "demo", url: publicFigmaUrl },
        ],
      }),
    ).toEqual({ version: 2 });

    const preflightPass = await expectJson<{
      passed: boolean;
      checkedVersion: number;
      links: { checkStatus: string }[];
    }>(await h.preflight(submissionId), 200);
    expect(preflightPass).toMatchObject({ passed: true, checkedVersion: 2 });
    expect(preflightPass.links.every((item) => item.checkStatus === "PUBLIC_OK")).toBe(true);

    // Thành viên thường không được nộp (403 NOT_TEAM_LEADER); sai X-Submission-Version bị 409 CONFLICT.
    await expectApiError(await h.submit(submissionId, 2, h.memberAuth), 403, "NOT_TEAM_LEADER");
    await expectApiError(await h.submit(submissionId, 1), 409, "CONFLICT");
    expect(await h.submitOk(submissionId, 2)).toEqual({
      status: "SUBMITTED",
      submittedVersion: 3,
      submittedAt: h.clock.now().toISOString(),
    });
  });

  it("soạn, nộp nhiều phiên bản bất biến, API-87 + Worker mở 24h, Trưởng nhóm sửa trong hạn, giữ lịch sử nhất quán và mở chấm", async () => {
    const h = await createE2EHarness();
    const { submissionId, file: attachedFile } = await h.initWithCleanFile("architecture.pdf", "b");

    const repoUrl = "https://github.com/ud-nexus/e2e-repo";
    const deckV1Url = "https://drive.google.com/file/d/deck-v1/view";
    const deckV2Url = "https://drive.google.com/file/d/deck-v2/view";
    const demoV2Url = "https://www.figma.com/file/demo-v2";
    const draftOnlyDeckUrl = "https://drive.google.com/file/d/draft-only-deck/view";
    h.setPublicUrls(repoUrl, deckV1Url, deckV2Url, demoV2Url, draftOnlyDeckUrl);

    // 1. Soạn nhiều phiên bản nháp: v1 AUTOSAVE -> v2 MANUAL -> xung đột v3 LOCAL_RECOVERY.
    const initialLinks = [
      { fieldKey: "repo", url: repoUrl },
      { fieldKey: "deck", url: deckV1Url },
    ];
    await h.saveDraftOk(submissionId, {
      baseVersion: 0,
      fields: { problem: "Vấn đề bản 1", solution: "Giải pháp bản 1" },
      links: initialLinks,
    });
    h.clock.advance(5 * 60_000);
    await h.saveDraftOk(
      submissionId,
      {
        baseVersion: 1,
        source: "MANUAL",
        fields: { problem: "Vấn đề bản 2", solution: "Giải pháp bản 2" },
        links: initialLinks,
      },
      h.memberAuth,
    );
    expect(
      await expectApiError(
        await h.saveDraft(submissionId, {
          baseVersion: 1,
          fields: { problem: "Ý tưởng khôi phục từ máy Leader", solution: "Giải pháp bản 1" },
          links: initialLinks,
        }),
        409,
        "VERSION_CONFLICT",
      ),
    ).toMatchObject({ details: { currentVersion: 2, recoveryVersion: 3 } });

    // 2. Nộp lần 1 (v4 OFFICIAL) + replay Idempotency-Key.
    h.clock.advance(5 * 60_000);
    await expectJson(await h.preflight(submissionId), 200);
    const firstSubmitKey = randomUUID();
    const firstSubmit = await h.submitOk(submissionId, 2, h.leaderAuth, firstSubmitKey);
    expect(firstSubmit).toEqual({
      status: "SUBMITTED",
      submittedVersion: 4,
      submittedAt: h.clock.now().toISOString(),
    });
    expect(await h.submitOk(submissionId, 2, h.leaderAuth, firstSubmitKey)).toEqual(firstSubmit);

    // 3. Khôi phục v3 -> v5 MANUAL, lưu v6 MANUAL rồi nộp lại trước hạn -> v7 OFFICIAL.
    h.clock.advance(10 * 60_000);
    expect(await expectJson(await h.restoreVersion(submissionId, 3), 200)).toMatchObject({
      version: 5,
      restoredFromVersion: 3,
      status: "SUBMITTED",
    });
    h.clock.advance(10 * 60_000);
    expect(
      await h.saveDraftOk(submissionId, {
        baseVersion: 5,
        source: "MANUAL",
        fields: { problem: "Vấn đề chính thức lần 2", solution: "Giải pháp hoàn chỉnh v2" },
        links: [
          { fieldKey: "repo", url: repoUrl },
          { fieldKey: "deck", url: deckV2Url },
          { fieldKey: "demo", url: demoV2Url },
        ],
      }),
    ).toEqual({ version: 6 });

    h.clock.advance(5 * 60_000);
    expect(await expectJson(await h.preflight(submissionId), 200)).toMatchObject({
      passed: true,
      checkedVersion: 6,
    });
    const secondSubmit = await h.submitOk(submissionId, 6);
    expect(secondSubmit).toEqual({
      status: "SUBMITTED",
      submittedVersion: 7,
      submittedAt: h.clock.now().toISOString(),
    });

    const officialV4Snapshot = await h.readVersion(submissionId, 4);
    const officialV7Snapshot = await h.readVersion(submissionId, 7);
    const officialV7Manifest = officialV7Snapshot.content as unknown as OfficialManifest;
    const repoLinkId = officialV7Manifest.linksSnapshot.find((l) => l.fieldKey === "repo")!.linkId;
    const deckLinkId = officialV7Manifest.linksSnapshot.find((l) => l.fieldKey === "deck")!.linkId;
    const demoLinkId = officialV7Manifest.linksSnapshot.find((l) => l.fieldKey === "demo")!.linkId;

    // 4. Lưu thêm bản nháp v8 sau khi nộp (đổi URL deck + xóa demo khỏi nháp); không cho đóng vòng sớm.
    h.clock.advance(5 * 60_000);
    expect(
      await h.saveDraftOk(
        submissionId,
        {
          baseVersion: 6,
          fields: { problem: "Nháp sau khi đã nộp (chưa nộp lại)" },
          links: [
            { fieldKey: "repo", url: repoUrl },
            { fieldKey: "deck", url: draftOnlyDeckUrl },
          ],
        },
        h.memberAuth,
      ),
    ).toEqual({ version: 8 });
    await expectApiError(await h.updateRoundStatus("CLOSED"), 409, "CONFLICT");

    // 5. Quá hạn nộp: API-35 trả 409 DEADLINE_PASSED; BTC đóng vòng qua API-87 để tự enqueue T-088.
    h.clock.set(new Date(ROUND_DEADLINE.getTime() + 1));
    await expectApiError(await h.submit(submissionId, 8), 409, "DEADLINE_PASSED");

    h.clock.set(new Date("2027-02-06T09:00:00.000Z"));
    expect(await expectJson(await h.updateRoundStatus("CLOSED"), 200)).toMatchObject({
      roundId: h.round.id,
      status: "CLOSED",
    });
    await h.attachEligibleJudges(submissionId);

    // Sau khi nộp, deck bị chuyển riêng tư và demo trả 404; bản nháp draftOnlyDeckUrl vẫn công khai.
    h.responsesByUrl[deckV2Url] = googlePrivateRedirect(deckV2Url);
    h.responsesByUrl[demoV2Url] = NOT_FOUND_RESPONSE;

    const recheckAt = h.clock.now();
    const workerRecheck = await h.runWorkerOutbox();
    expect(workerRecheck.processedCount).toBe(1);
    expect([...workerRecheck.verifiedUrls].sort()).toEqual([deckV2Url, demoV2Url, repoUrl].sort());
    expect(workerRecheck.verifiedUrls).not.toContain(draftOnlyDeckUrl);

    expect(
      await db.prisma.submissionLink.findUniqueOrThrow({
        where: { submissionId_fieldKey: { submissionId, fieldKey: "repo" } },
      }),
    ).toMatchObject({ checkStatus: "PUBLIC_OK", recheckedBeforeJudgingAt: recheckAt });
    expect(
      await db.prisma.submissionLink.findUniqueOrThrow({
        where: { submissionId_fieldKey: { submissionId, fieldKey: "deck" } },
      }),
    ).toMatchObject({
      url: draftOnlyDeckUrl,
      checkStatus: "PENDING",
      recheckedBeforeJudgingAt: null,
    });

    const expectedDeadline = new Date(recheckAt.getTime() + SUBMISSION_LINK_FIX_WINDOW_MS);
    expect(await h.readSubmission(submissionId)).toMatchObject({
      status: "LINK_FIX_REQUIRED",
      submittedVersionNo: 7,
      currentVersionNo: 8,
      linkFixDeadline: expectedDeadline,
      officialLinkCheck: {
        version: 7,
        links: [
          {
            linkId: deckLinkId,
            fieldKey: "deck",
            checkStatus: "PRIVATE",
            failureReason: "GOOGLE_LOGIN_REQUIRED",
          },
          {
            linkId: demoLinkId,
            fieldKey: "demo",
            checkStatus: "UNREACHABLE",
            failureReason: "HTTP_NOT_FOUND",
          },
          { linkId: repoLinkId, fieldKey: "repo", checkStatus: "PUBLIC_OK", failureReason: null },
        ],
      },
    });

    // Đúng 1 thông báo IN_APP cho mỗi thành viên đang hoạt động và linkFixDeadline === createdAt + 24h.
    const inAppNotices = await db.prisma.notification.findMany({
      where: { eventType: "SUBMISSION_LINK_FIX_REQUIRED", channel: "IN_APP" },
    });
    expect(inAppNotices.map((n) => n.userId).sort()).toEqual([h.leader.id, h.member.id].sort());
    for (const notice of inAppNotices) {
      expect(notice.createdAt.getTime()).toBe(recheckAt.getTime());
      expect(expectedDeadline.getTime() - notice.createdAt.getTime()).toBe(
        SUBMISSION_LINK_FIX_WINDOW_MS,
      );
    }
    expect(
      await db.prisma.outboxEvent.findFirstOrThrow({
        where: { eventType: SUBMISSION_LINK_FIX_EXPIRE_EVENT },
      }),
    ).toMatchObject({ status: "PENDING", availableAt: new Date(expectedDeadline.getTime() + 1) });

    // API-87 chặn mở chấm khi bài còn trong cửa sổ 24h; API-28 giữ nháp v8 + hiện đúng 2 link lỗi.
    await expectApiError(await h.updateRoundStatus("JUDGING"), 409, "CONFLICT");
    const detailInWindow = await h.getDetail(h.memberAuth);
    expect(detailInWindow).toMatchObject({
      status: "LINK_FIX_REQUIRED",
      fields: { problem: "Nháp sau khi đã nộp (chưa nộp lại)" },
      linkFixDeadline: expectedDeadline.toISOString(),
    });
    expect(detailInWindow.links.find((l) => l.fieldKey === "deck")?.url).toBe(draftOnlyDeckUrl);
    expect(detailInWindow.linkFixLinks?.map((l) => l.linkId).sort()).toEqual(
      [deckLinkId, demoLinkId].sort(),
    );

    // 6. Kiểm tra quyền, CSRF, phạm vi, URL lỗi và tranh chấp đồng thời trên API-36 trong hạn 24h.
    h.clock.advance(12 * 60 * 60 * 1000);
    const fixedDeckUrlA = "https://drive.google.com/file/d/deck-fixed-a/view";
    const fixedDeckUrlB = "https://drive.google.com/file/d/deck-fixed-b/view";
    const stillPrivateUrl = "https://drive.google.com/file/d/still-private/view";
    h.setPublicUrls(fixedDeckUrlA, fixedDeckUrlB);
    h.responsesByUrl[stillPrivateUrl] = googlePrivateRedirect(stillPrivateUrl);

    const invalidFixCases: readonly [string, Record<string, unknown>, ActorAuth, number, string][] =
      [
        [deckLinkId, { url: fixedDeckUrlA }, h.memberAuth, 403, "NOT_TEAM_LEADER"],
        [deckLinkId, { url: fixedDeckUrlA }, h.outsiderAuth, 404, "NOT_FOUND"],
        [
          deckLinkId,
          { url: fixedDeckUrlA },
          { ...h.leaderAuth, headers: { ...h.leaderAuth.headers, [CSRF_HEADER]: "" } },
          403,
          "CSRF_INVALID",
        ],
        [repoLinkId, { url: fixedDeckUrlA }, h.leaderAuth, 409, "CONFLICT"],
        [deckLinkId, { url: fixedDeckUrlA, fields: {} }, h.leaderAuth, 409, "CONFLICT"],
        [deckLinkId, { url: stillPrivateUrl }, h.leaderAuth, 409, "LINK_NOT_PUBLIC"],
        [
          deckLinkId,
          { url: "https://evil.example/fix" },
          h.leaderAuth,
          400,
          "LINK_DOMAIN_NOT_ALLOWED",
        ],
      ];
    for (const [targetLinkId, body, auth, status, errorCode] of invalidFixCases) {
      await expectApiError(
        await h.fixLink(submissionId, targetLinkId, body, auth),
        status,
        errorCode,
      );
    }

    const [raceA, raceB] = await Promise.all([
      h.fixLink(submissionId, deckLinkId, { url: fixedDeckUrlA }),
      h.fixLink(submissionId, deckLinkId, { url: fixedDeckUrlB }),
    ]);
    expect([raceA.status, raceB.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const winnerRes = raceA.status === 200 ? raceA : raceB;
    await expectApiError(raceA.status === 409 ? raceA : raceB, 409, "CONFLICT");
    const firstFix = await expectJson<{
      status: string;
      submittedVersion: number;
      linkFixDeadline: string | null;
      link: { linkId: string; url: string; checkStatus: string };
    }>(winnerRes, 200);
    const winningDeckUrl = firstFix.link.url;
    expect([fixedDeckUrlA, fixedDeckUrlB]).toContain(winningDeckUrl);
    expect(firstFix).toMatchObject({
      status: "LINK_FIX_REQUIRED",
      submittedVersion: 9,
      linkFixDeadline: expectedDeadline.toISOString(),
      link: { linkId: deckLinkId, checkStatus: "PUBLIC_OK" },
    });
    expect((await h.getDetail()).linkFixLinks?.map((l) => l.linkId)).toEqual([demoLinkId]);

    // 7. Sửa liên kết cuối tại đúng mốc ranh giới deadline (now === linkFixDeadline -> vẫn trong hạn).
    h.clock.set(expectedDeadline);
    h.setPublicUrls(demoV2Url);
    expect(
      await expectJson(await h.fixLink(submissionId, demoLinkId, { url: demoV2Url }), 200),
    ).toMatchObject({
      status: "SUBMITTED",
      submittedVersion: 10,
      linkFixDeadline: null,
      link: { linkId: demoLinkId, url: demoV2Url, checkStatus: "PUBLIC_OK" },
    });

    // 8. Kiểm tra lịch sử phiên bản (API-32), tính bất biến v4/v7, manifest LINK_FIX v10 và mở chấm API-87.
    await h.expectVersionHistory(
      submissionId,
      [
        { version: 10, source: "LINK_FIX" },
        { version: 9, source: "LINK_FIX" },
        { version: 8, source: "AUTOSAVE" },
        { version: 7, source: "OFFICIAL" },
        { version: 6, source: "MANUAL" },
        { version: 5, source: "MANUAL" },
        { version: 4, source: "OFFICIAL" },
        { version: 3, source: "LOCAL_RECOVERY" },
        { version: 2, source: "MANUAL" },
        { version: 1, source: "AUTOSAVE" },
      ],
      h.memberAuth,
    );
    expect(await h.readVersion(submissionId, 4)).toEqual(officialV4Snapshot);
    expect(await h.readVersion(submissionId, 7)).toEqual(officialV7Snapshot);
    expect(await h.readVersion(submissionId, 10)).toMatchObject({
      source: "LINK_FIX",
      createdById: h.leader.id,
      content: {
        fields: officialV7Manifest.fields,
        filesSnapshot: [
          {
            fileId: attachedFile.id,
            objectKey: attachedFile.storageKey,
            sha256: attachedFile.sha256,
            originalName: attachedFile.originalName,
          },
        ],
        linksSnapshot: [
          { linkId: deckLinkId, fieldKey: "deck", url: winningDeckUrl },
          { linkId: demoLinkId, fieldKey: "demo", url: demoV2Url },
          { linkId: repoLinkId, fieldKey: "repo", url: repoUrl },
        ],
      },
    });
    expect(await h.readSubmission(submissionId)).toMatchObject({
      status: "SUBMITTED",
      currentVersionNo: 8,
      submittedVersionNo: 10,
      submittedAt: new Date(secondSubmit.submittedAt),
      linkFixDeadline: null,
    });
    expect(
      await db.prisma.auditLog.count({
        where: { targetId: submissionId, action: "SUBMISSION_LINK_FIXED" },
      }),
    ).toBe(2);

    expect(await expectJson(await h.updateRoundStatus("JUDGING"), 200)).toEqual({
      roundId: h.round.id,
      status: "JUDGING",
      competitionStatus: "JUDGING",
    });
    expect(await h.readSubmission(submissionId)).toMatchObject({
      status: "UNDER_REVIEW",
      submittedVersionNo: 10,
    });

    // Đồng hồ qua deadline + 1ms -> Worker bỏ qua sự kiện hết hạn an toàn vì đã sửa xong.
    h.clock.advance(1);
    expect((await h.runWorkerOutbox()).processedCount).toBe(1);
    expect(
      await db.prisma.auditLog.count({
        where: { targetId: submissionId, action: "SUBMISSION_LINK_FIX_EXPIRED" },
      }),
    ).toBe(0);
  });

  it("từ chối sửa khi quá hạn 24 giờ, Worker ghi SUBMISSION_LINK_FIX_EXPIRED và API-87 mở chấm trên phần còn truy cập được", async () => {
    const h = await createE2EHarness();
    const { submissionId, file: attachedFile } = await h.initWithCleanFile("report.pdf", "c");

    const repoUrl = "https://github.com/ud-nexus/expiry-repo";
    const deckUrl = "https://drive.google.com/file/d/expiry-deck/view";
    const lateReplacementUrl = "https://drive.google.com/file/d/too-late-deck/view";
    h.setPublicUrls(repoUrl, deckUrl, lateReplacementUrl);

    await h.saveDraftOk(submissionId, {
      baseVersion: 0,
      source: "MANUAL",
      fields: { problem: "Bài toán kiểm thử quá hạn 24h" },
      links: [
        { fieldKey: "repo", url: repoUrl },
        { fieldKey: "deck", url: deckUrl },
      ],
    });
    await expectJson(await h.preflight(submissionId), 200);
    await h.submitOk(submissionId, 1);

    const manifest = (await h.readVersion(submissionId, 2)).content as unknown as OfficialManifest;
    const repoLinkId = manifest.linksSnapshot.find((l) => l.fieldKey === "repo")!.linkId;
    const deckLinkId = manifest.linksSnapshot.find((l) => l.fieldKey === "deck")!.linkId;

    // BTC đóng vòng qua API-87 (tự enqueue SUBMISSION_LINK_RECHECK) và phân công 2 Giám khảo hợp lệ.
    h.clock.set(new Date("2027-02-06T10:00:00.000Z"));
    await expectJson(await h.updateRoundStatus("CLOSED"), 200);
    await h.attachEligibleJudges(submissionId);
    h.responsesByUrl[deckUrl] = googlePrivateRedirect(deckUrl);

    const openedAt = h.clock.now();
    const deadline = new Date(openedAt.getTime() + SUBMISSION_LINK_FIX_WINDOW_MS);
    expect((await h.runWorkerOutbox()).processedCount).toBe(1);

    // Đúng mốc deadline: chưa quá hạn nên Worker chưa hết hạn, API-28 vẫn mở linkFixLinks, API-87 chưa cho mở chấm.
    h.clock.set(deadline);
    expect((await h.runWorkerOutbox()).processedCount).toBe(0);
    expect((await h.getDetail()).linkFixLinks?.map((l) => l.linkId)).toEqual([deckLinkId]);
    await expectApiError(await h.updateRoundStatus("JUDGING"), 409, "CONFLICT");

    // Vượt quá hạn +1ms: API-36 trả 409 LINK_FIX_WINDOW_CLOSED, API-28 ẩn linkFixLinks, API-87 chờ Worker ghi expiredAt.
    h.clock.advance(1);
    const expiredAt = h.clock.now();
    await expectApiError(
      await h.fixLink(submissionId, deckLinkId, { url: lateReplacementUrl }),
      409,
      "LINK_FIX_WINDOW_CLOSED",
    );
    const pastDeadlineDetail = await h.getDetail();
    expect(pastDeadlineDetail.status).toBe("LINK_FIX_REQUIRED");
    expect(pastDeadlineDetail.linkFixLinks).toBeUndefined();
    await expectApiError(await h.updateRoundStatus("JUDGING"), 409, "CONFLICT");

    // Worker xử lý SUBMISSION_LINK_FIX_EXPIRE -> ghi audit log + expiredAt.
    expect((await h.runWorkerOutbox()).processedCount).toBe(1);
    expect(
      await db.prisma.outboxEvent.findFirstOrThrow({
        where: { eventType: SUBMISSION_LINK_FIX_EXPIRE_EVENT },
      }),
    ).toMatchObject({ status: "DONE" });
    expect(
      await db.prisma.auditLog.findMany({
        where: { targetId: submissionId, action: "SUBMISSION_LINK_FIX_EXPIRED" },
      }),
    ).toMatchObject([
      {
        action: "SUBMISSION_LINK_FIX_EXPIRED",
        targetType: "SUBMISSION",
        targetId: submissionId,
        afterData: {
          submittedVersion: 2,
          deadline: deadline.toISOString(),
          unresolvedLinkIds: [deckLinkId],
        },
      },
    ]);

    // Sau khi Worker ghi expiredAt, BTC mở chấm qua API-87 -> UNDER_REVIEW trên phần còn truy cập được.
    expect(await expectJson(await h.updateRoundStatus("JUDGING"), 200)).toEqual({
      roundId: h.round.id,
      status: "JUDGING",
      competitionStatus: "JUDGING",
    });
    expect(await h.readSubmission(submissionId)).toMatchObject({
      status: "UNDER_REVIEW",
      submittedVersionNo: 2,
      officialLinkCheck: {
        version: 2,
        expiredAt: expiredAt.toISOString(),
        links: [
          { linkId: deckLinkId, checkStatus: "PRIVATE" },
          { linkId: repoLinkId, checkStatus: "PUBLIC_OK" },
        ],
      },
    });
    expect(await h.readVersion(submissionId, 2)).toMatchObject({
      source: "OFFICIAL",
      content: {
        filesSnapshot: [
          {
            fileId: attachedFile.id,
            objectKey: attachedFile.storageKey,
            sha256: attachedFile.sha256,
            originalName: attachedFile.originalName,
          },
        ],
      },
    });
    await h.expectVersionHistory(submissionId, [
      { version: 2, source: "OFFICIAL" },
      { version: 1, source: "MANUAL" },
    ]);
    expect(
      await db.prisma.outboxEvent.findFirstOrThrow({
        where: { eventType: SUBMISSION_LINK_RECHECK_EVENT },
      }),
    ).toMatchObject({ status: "DONE" });
  });
});
