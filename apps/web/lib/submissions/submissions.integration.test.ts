// Test tích hợp nhóm Bài nộp đa vòng (T-055: U07, QT7, D14, B02, QT10) trên PostgreSQL 17 + Redis thật.
// Không phụ thuộc dữ liệu seed; dùng schema cô lập `it_t055` và hậu tố khóa Redis riêng để dọn sạch.
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

import {
  readRedisUrl,
  SUBMISSION_FILE_CLEANUP,
  SUBMISSION_FILE_SCAN,
  submissionFileCleanupSchema,
  submissionFieldLockKey,
  submissionFieldLocksIndexKey,
  type SubmissionLinkVerificationResult,
} from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  quoteSqlIdentifier,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import {
  createObjectStorage,
  getS3ObjectBytes,
  readS3StorageConfig,
} from "@ud-nexus/object-storage";
import Redis from "ioredis";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import {
  acquireSubmissionFieldLockEndpoint,
  fixSubmissionLinkEndpoint,
  initRoundSubmissionEndpoint,
  listSubmissionVersionsEndpoint,
  openRoundSubmissionEndpoint,
  preflightSubmissionEndpoint,
  releaseSubmissionFieldLockEndpoint,
  restoreSubmissionVersionEndpoint,
  saveSubmissionDraftEndpoint,
  submitSubmissionEndpoint,
} from "./endpoints";
import { createRedisSubmissionFieldLockStore, type SubmissionFieldLockStore } from "./field-locks";
import {
  createAcquireSubmissionFieldLockHandler,
  createInitRoundSubmissionHandler,
  createListSubmissionVersionsHandler,
  createOpenRoundSubmissionHandler,
  createReleaseSubmissionFieldLockHandler,
  createRestoreSubmissionVersionHandler,
  createSaveSubmissionDraftHandler,
  type DraftUpdatedEvent,
  type FieldLockChangedEvent,
  type SubmissionDeps,
} from "./handlers";
import {
  createDeleteSubmissionFileRoute,
  createDownloadSubmissionFileRoute,
  createUploadSubmissionFileRoute,
} from "./file-handlers";
import { lockSubmissionForUpdate } from "@/lib/locks/submission";
import { createFixSubmissionLinkHandler } from "./link-fix";
import { enqueueSubmissionLinkRecheck } from "./link-recheck";
import { createPreflightSubmissionHandler, createSubmitSubmissionHandler } from "./submit-handlers";

const NOW = new Date("2027-01-05T10:00:00.000Z");
const DEADLINE = new Date("2027-01-10T12:00:00.000Z");
const WEB_ORIGIN = "http://localhost:3000";
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let db: IsolatedTestDatabase;
let factories: TestFactories;
let redis: Redis;
const trackedSubmissionIds = new Set<string>();
const submitRedisKeys = new Set<string>();
const trackedFieldKeys = ["problem", "solution", "summary", "budget", "deck", "repo", "demo"];

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t055");
  factories = createTestFactories(db.prisma);
  redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 1 });
}, 120_000);

async function cleanupRedisLocks() {
  if (submitRedisKeys.size > 0) {
    await redis.del(...submitRedisKeys);
    submitRedisKeys.clear();
  }
  if (trackedSubmissionIds.size === 0) return;
  const keys: string[] = [];
  for (const subId of trackedSubmissionIds) {
    keys.push(submissionFieldLocksIndexKey(subId));
    for (const fieldKey of trackedFieldKeys) {
      keys.push(submissionFieldLockKey(subId, fieldKey));
    }
  }
  await redis.del(...keys);
  trackedSubmissionIds.clear();
}

function linkResult(
  url: string,
  checkStatus: "PUBLIC_OK" | "PRIVATE" = "PUBLIC_OK",
): SubmissionLinkVerificationResult {
  return {
    ok: checkStatus === "PUBLIC_OK",
    checkStatus,
    failureReason: checkStatus === "PRIVATE" ? "GOOGLE_LOGIN_REQUIRED" : null,
    normalizedUrl: url,
    host: new URL(url).hostname,
    finalUrl: url,
    redirectCount: 0,
    checkedAt: NOW,
  };
}

const PUBLIC_URL = "https://drive.google.com/file/d/public";
const REPLACEMENT_URL = "https://drive.google.com/file/d/replacement";

async function setupPreflightFixture(
  verifyLink = (url: string) => Promise.resolve(linkResult(url)),
) {
  const fixture = await setupTeamFixture();
  const { id: submissionId } = await db.prisma.submission.create({
    data: { teamId: fixture.team.id, roundId: fixture.round.id },
  });
  trackedSubmissionIds.add(submissionId);
  const leaderAuth = await loginAs(fixture.leader);
  const memberAuth = await loginAs(fixture.member);
  const outsiderAuth = await loginAs(fixture.outsider);
  let now = NOW;
  const deps = { prisma: () => db.prisma, redis: () => redis, now: () => now, verifyLink };
  const preflight = apiRoute(preflightSubmissionEndpoint, createPreflightSubmissionHandler(deps));
  const submit = apiRoute(submitSubmissionEndpoint, createSubmitSubmissionHandler(deps));
  const { saveDraft: draft, restoreVersion } = buildRoutes({ now: deps.now });
  const context = { params: Promise.resolve({ submissionId }) };
  const baseUrl = `${WEB_ORIGIN}/api/v1/submissions/${submissionId}`;

  function redisKey(userId: string, key: string) {
    return `idem:${userId}:POST:/api/v1/submissions/${submissionId}/submit:${key.toLowerCase()}`;
  }

  function requestSubmit(
    auth = leaderAuth,
    key: string = randomUUID(),
    route = submit,
    expectedVersion: number | string | null = 1,
  ) {
    for (const { id } of [fixture.leader, fixture.member, fixture.outsider]) {
      submitRedisKeys.add(redisKey(id, key));
    }
    const headers = new Headers({ ...auth.headers, "Idempotency-Key": key });
    if (expectedVersion !== null) headers.set("X-Submission-Version", String(expectedVersion));
    return route(
      new Request(`${baseUrl}/submit`, {
        method: "POST",
        headers,
      }),
      context,
    );
  }

  function requestPreflight(auth = leaderAuth) {
    return preflight(
      new Request(`${baseUrl}/preflight`, { method: "POST", headers: auth.headers }),
      context,
    );
  }

  function saveDraft(baseVersion: number, problem: string, url = PUBLIC_URL) {
    return draft(
      new Request(`${baseUrl}/draft`, {
        method: "PATCH",
        headers: memberAuth.headers,
        body: JSON.stringify({
          baseVersion,
          fields: { problem },
          links: [{ fieldKey: "deck", url }],
        }),
      }),
      context,
    );
  }

  function restoreDraft(version: number) {
    return restoreVersion(
      new Request(`${baseUrl}/versions/${version}/restore`, {
        method: "POST",
        headers: memberAuth.headers,
      }),
      { params: Promise.resolve({ submissionId, version: String(version) }) },
    );
  }

  return {
    ...fixture,
    submissionId,
    leaderAuth,
    memberAuth,
    outsiderAuth,
    requestPreflight,
    requestSubmit,
    redisKey: (key: string) => redisKey(fixture.leader.id, key),
    saveDraft,
    restoreDraft,
    deps,
    setNow: (time: Date) => {
      now = time;
    },
  };
}

async function expectApiError(response: Response, status: number, errorCode: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ errorCode });
}

function testSignal() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("T-058: kiểm tra và nộp bài chính thức", () => {
  it("giới hạn phạm vi đội, yêu cầu CSRF và Idempotency-Key, trả 403 cho thành viên thường", async () => {
    const fixture = await setupPreflightFixture();
    await expectApiError(await fixture.requestPreflight(fixture.outsiderAuth), 404, "NOT_FOUND");
    await expectApiError(await fixture.requestSubmit(fixture.outsiderAuth), 404, "NOT_FOUND");
    await expectApiError(await fixture.requestSubmit(fixture.memberAuth), 403, "NOT_TEAM_LEADER");
    await expectApiError(
      await fixture.requestSubmit(fixture.leaderAuth, "invalid"),
      400,
      "VALIDATION_ERROR",
    );
    await expectApiError(
      await fixture.requestSubmit({
        ...fixture.leaderAuth,
        headers: { ...fixture.leaderAuth.headers, [CSRF_HEADER]: "" },
      }),
      403,
      "CSRF_INVALID",
    );
    expect(await db.prisma.submissionVersion.count()).toBe(0);
  });

  it("kiểm tra QT3, tệp đang quét và liên kết riêng tư, lưu kết quả và không chốt bản lỗi", async () => {
    const fixture = await setupPreflightFixture((url) =>
      Promise.resolve(linkResult(url, "PRIVATE")),
    );
    expect((await fixture.saveDraft(0, "Bản nháp")).status).toBe(200);
    const link = await db.prisma.submissionLink.findFirstOrThrow();
    await db.prisma.submissionFile.create({
      data: {
        submissionId: fixture.submissionId,
        storageKey: "pending.pdf",
        originalName: "pending.pdf",
        mimeType: "application/pdf",
        sizeBytes: 200,
        sha256: "a".repeat(64),
        uploadedById: fixture.leader.id,
      },
    });
    const response = await fixture.requestPreflight(fixture.memberAuth);
    expect(response.status).toBe(200);
    const result: unknown = await response.json();
    expect(result).toMatchObject({
      passed: false,
      links: [
        {
          id: link.id,
          checkStatus: "PRIVATE",
          failureReason: "GOOGLE_LOGIN_REQUIRED",
          hint: "Bật quyền xem công khai cho đường dẫn rồi kiểm tra lại.",
        },
      ],
    });
    expect(result).toHaveProperty(
      "checks",
      expect.arrayContaining([
        expect.objectContaining({ key: "FILE_FORMAT", ok: false, severity: "BLOCKING" }),
        expect.objectContaining({ key: "LINK_PUBLIC", ok: false, severity: "BLOCKING" }),
      ]),
    );
    expect(await db.prisma.submissionLink.findUnique({ where: { id: link.id } })).toMatchObject({
      checkStatus: "PRIVATE",
      checkedAt: NOW,
      failureReason: "GOOGLE_LOGIN_REQUIRED",
    });
    await expectApiError(await fixture.requestSubmit(), 409, "PREFLIGHT_FAILED");
    const leaderMembership = await db.prisma.teamMember.findFirstOrThrow({
      where: { userId: fixture.leader.id },
    });
    await db.prisma.teamMember.updateMany({
      where: { userId: fixture.member.id },
      data: { universityId: leaderMembership.universityId },
    });
    await expectApiError(await fixture.requestSubmit(), 409, "INTER_SCHOOL_REQUIRED");
    expect(await db.prisma.submissionVersion.count({ where: { source: "OFFICIAL" } })).toBe(0);
  });

  it("cuộc thi mặc định (minUniversities = 1) cho đội cùng trường qua preflight và nộp bài 200 (T-419)", async () => {
    const fixture = await setupPreflightFixture();
    await db.prisma.competition.update({
      where: { id: fixture.competition.id },
      data: { minUniversities: 1 },
    });
    const leaderMembership = await db.prisma.teamMember.findFirstOrThrow({
      where: { userId: fixture.leader.id },
    });
    await db.prisma.teamMember.updateMany({
      where: { userId: fixture.member.id },
      data: { universityId: leaderMembership.universityId },
    });
    expect((await fixture.saveDraft(0, "Bài cùng trường")).status).toBe(200);
    await db.prisma.submissionFile.create({
      data: {
        submissionId: fixture.submissionId,
        storageKey: "same-school.pdf",
        originalName: "same-school.pdf",
        mimeType: "application/pdf",
        sizeBytes: 120,
        sha256: "c".repeat(64),
        uploadedById: fixture.leader.id,
        scanStatus: "CLEAN",
      },
    });
    const preflightRes = await fixture.requestPreflight();
    expect(preflightRes.status).toBe(200);
    const preflightBody = (await preflightRes.json()) as {
      passed: boolean;
      checks: Array<{ key: string }>;
    };
    expect(preflightBody.passed).toBe(true);
    expect(preflightBody.checks.find((c) => c.key === "INTER_SCHOOL")).toBeUndefined();

    const submitRes = await fixture.requestSubmit();
    expect(submitRes.status).toBe(200);
    expect(await submitRes.json()).toMatchObject({ status: "SUBMITTED" });
  });

  it("nộp và nộp lại với manifest bất biến, phân bổ sau LOCAL_RECOVERY và replay cả sau hạn", async () => {
    const fixture = await setupPreflightFixture();
    await db.prisma.user.update({
      where: { id: fixture.member.id },
      data: { verificationStatus: "UNVERIFIED", verifiedAt: null },
    });
    expect((await fixture.saveDraft(0, "Bản đầu")).status).toBe(200);
    await expectApiError(await fixture.saveDraft(0, "Bản cục bộ"), 409, "VERSION_CONFLICT");
    const file = await db.prisma.submissionFile.create({
      data: {
        submissionId: fixture.submissionId,
        storageKey: "clean.pdf",
        originalName: "clean.pdf",
        mimeType: "application/pdf",
        sizeBytes: 200,
        sha256: "b".repeat(64),
        uploadedById: fixture.leader.id,
        scanStatus: "CLEAN",
      },
    });
    const preflight = await fixture.requestPreflight();
    const checklist: unknown = await preflight.json();
    expect(checklist).toHaveProperty("passed", true);
    expect(checklist).toHaveProperty(
      "checks",
      expect.arrayContaining([
        expect.objectContaining({ key: "MEMBER_VERIFIED", ok: false, severity: "WARNING" }),
      ]),
    );
    const key = randomUUID();
    const submitted = await fixture.requestSubmit(fixture.leaderAuth, key);
    expect(submitted.status).toBe(200);
    expect(await redis.ttl(fixture.redisKey(key))).toBeGreaterThan(86_390);
    const receipt = { status: "SUBMITTED", submittedVersion: 3, submittedAt: NOW.toISOString() };
    expect(await submitted.json()).toEqual(receipt);
    expect(
      await db.prisma.submission.findUniqueOrThrow({ where: { id: fixture.submissionId } }),
    ).toMatchObject({
      status: "SUBMITTED",
      currentVersionNo: 1,
      submittedVersionNo: 3,
      submittedById: fixture.leader.id,
      submittedAt: NOW,
    });
    expect((await fixture.saveDraft(1, "Bản tiếp theo", REPLACEMENT_URL)).status).toBe(200);
    expect(
      await db.prisma.submission.findUniqueOrThrow({ where: { id: fixture.submissionId } }),
    ).toMatchObject({
      currentVersionNo: 4,
      submittedVersionNo: 3,
    });
    expect(
      await db.prisma.submissionVersion.findFirstOrThrow({ where: { versionNo: 3 } }),
    ).toMatchObject({
      source: "OFFICIAL",
      content: {
        fields: { problem: "Bản đầu" },
        linksSnapshot: [{ fieldKey: "deck", url: PUBLIC_URL }],
        filesSnapshot: [
          {
            fileId: file.id,
            objectKey: file.storageKey,
            sha256: file.sha256,
            originalName: file.originalName,
          },
        ],
      },
    });
    const resubmitted = await fixture.requestSubmit(undefined, undefined, undefined, 4);
    expect(resubmitted.status).toBe(200);
    expect(await resubmitted.json()).toMatchObject({ submittedVersion: 5 });
    const restored = await fixture.restoreDraft(3);
    expect(restored.status).toBe(200);
    expect(await restored.json()).toMatchObject({
      version: 6,
      restoredFromVersion: 3,
      fields: { problem: "Bản đầu" },
      links: [{ url: PUBLIC_URL }],
    });
    expect(
      await db.prisma.submission.findUniqueOrThrow({ where: { id: fixture.submissionId } }),
    ).toMatchObject({
      currentVersionNo: 6,
      submittedVersionNo: 5,
    });
    await db.prisma.round.update({
      where: { id: fixture.round.id },
      data: { submissionDeadline: new Date(NOW.getTime() - 1), status: "CLOSED" },
    });
    const replay = await fixture.requestSubmit(fixture.leaderAuth, key.toUpperCase());
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(receipt);
    await expectApiError(await fixture.requestSubmit(), 409, "DEADLINE_PASSED");
    expect(await db.prisma.submissionVersion.count({ where: { source: "OFFICIAL" } })).toBe(2);
  });

  it("chặn gửi đồng thời cùng khóa và kết quả kiểm tra cũ khi autosave đổi liên kết", async () => {
    const started = testSignal();
    const finish = testSignal();
    const fixture = await setupPreflightFixture(async (url) => {
      started.resolve();
      await finish.promise;
      return linkResult(url);
    });
    expect((await fixture.saveDraft(0, "Bản đầu")).status).toBe(200);
    const key = randomUUID();
    const inFlight = fixture.requestSubmit(fixture.leaderAuth, key);
    try {
      await started.promise;
      await expectApiError(await fixture.requestSubmit(fixture.leaderAuth, key), 409, "CONFLICT");
      expect((await fixture.saveDraft(1, "Bản mới", REPLACEMENT_URL)).status).toBe(200);
    } finally {
      finish.resolve();
    }
    await expectApiError(await inFlight, 409, "CONFLICT");
    expect(await db.prisma.submissionLink.findFirstOrThrow()).toMatchObject({
      url: REPLACEMENT_URL,
      checkStatus: "PENDING",
    });
    expect((await fixture.requestSubmit(fixture.leaderAuth, key, undefined, 2)).status).toBe(200);
    expect(await db.prisma.submissionVersion.count({ where: { source: "OFFICIAL" } })).toBe(1);
  });

  it("dùng giờ máy chủ tại lúc chốt khi deadline đi qua trong lúc đợi kiểm tra liên kết", async () => {
    const started = testSignal();
    const finish = testSignal();
    const fixture = await setupPreflightFixture(async (url) => {
      started.resolve();
      await finish.promise;
      return linkResult(url);
    });
    expect((await fixture.saveDraft(0, "Bản đầu")).status).toBe(200);
    await db.prisma.round.update({
      where: { id: fixture.round.id },
      data: { submissionDeadline: new Date(NOW.getTime() + 1000) },
    });
    const inFlight = fixture.requestSubmit();
    await started.promise;
    fixture.setNow(new Date(NOW.getTime() + 1001));
    finish.resolve();
    await expectApiError(await inFlight, 409, "DEADLINE_PASSED");
    expect(await db.prisma.submissionVersion.count({ where: { source: "OFFICIAL" } })).toBe(0);
  });

  it("giữ kết quả kiểm tra mới nhất khi hai yêu cầu kiểm tra cùng liên kết chồng lấn", async () => {
    const started = testSignal();
    const finish = testSignal();
    let first = true;
    const fixture = await setupPreflightFixture(async (url) => {
      if (first) {
        first = false;
        started.resolve();
        await finish.promise;
        return linkResult(url);
      }
      return { ...linkResult(url, "PRIVATE"), checkedAt: new Date(NOW.getTime() + 1) };
    });
    expect((await fixture.saveDraft(0, "Bản đầu")).status).toBe(200);
    const older = fixture.requestPreflight();
    try {
      await started.promise;
      const newer = await fixture.requestPreflight();
      expect(newer.status).toBe(200);
      expect(await newer.json()).toHaveProperty("passed", false);
    } finally {
      finish.resolve();
    }
    await expectApiError(await older, 409, "CONFLICT");
    expect(await db.prisma.submissionLink.findFirstOrThrow()).toMatchObject({
      checkStatus: "PRIVATE",
    });
  });

  it("giữ lỗi timeout từ dịch vụ liên kết và cho thử lại cùng khóa khi tài liệu truy cập được", async () => {
    let reachable = false;
    const fixture = await setupPreflightFixture((url) =>
      Promise.resolve(
        reachable
          ? linkResult(url)
          : {
              ...linkResult(url),
              ok: false,
              checkStatus: "UNREACHABLE",
              failureReason: "REQUEST_TIMEOUT",
            },
      ),
    );
    expect((await fixture.saveDraft(0, "Bản đầu")).status).toBe(200);
    const preflight = await fixture.requestPreflight();
    expect(preflight.status).toBe(200);
    expect(await preflight.json()).toMatchObject({
      passed: false,
      links: [
        {
          checkStatus: "UNREACHABLE",
          failureReason: "REQUEST_TIMEOUT",
          hint: "Thử kiểm tra lại sau. Nếu vẫn gặp lỗi, mở đường dẫn để kiểm tra URL.",
        },
      ],
    });
    const key = randomUUID();
    await expectApiError(
      await fixture.requestSubmit(fixture.leaderAuth, key),
      409,
      "PREFLIGHT_FAILED",
    );
    expect(await db.prisma.submissionLink.findFirstOrThrow()).toMatchObject({
      checkStatus: "UNREACHABLE",
      failureReason: "REQUEST_TIMEOUT",
    });
    expect(await db.prisma.submissionVersion.count({ where: { source: "OFFICIAL" } })).toBe(0);
    reachable = true;
    const retried = await fixture.requestSubmit(fixture.leaderAuth, key);
    expect(retried.status).toBe(200);
    expect(await retried.json()).toMatchObject({ submittedVersion: 2 });
    expect(await db.prisma.submissionLink.findFirstOrThrow()).toMatchObject({
      checkStatus: "PUBLIC_OK",
      failureReason: null,
    });
  });

  it("tuần tự hóa hai lần chốt đồng thời khác khóa dù cùng đọc một bản nháp", async () => {
    const bothStarted = testSignal();
    const finish = testSignal();
    let checks = 0;
    const fixture = await setupPreflightFixture(async (url) => {
      if (++checks === 2) bothStarted.resolve();
      await finish.promise;
      return linkResult(url);
    });
    expect((await fixture.saveDraft(0, "Bản đầu")).status).toBe(200);
    const attempts = [fixture.requestSubmit(), fixture.requestSubmit()];
    await bothStarted.promise;
    finish.resolve();
    const responses = await Promise.all(attempts);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await db.prisma.submissionVersion.count({ where: { source: "OFFICIAL" } })).toBe(1);
  });

  it("rollback cả manifest và con trỏ nếu ghi Redis lỗi, tự phục hồi receipt của giao dịch rollback", async () => {
    const fixture = await setupPreflightFixture();
    expect((await fixture.saveDraft(0, "Bản đầu")).status).toBe(200);
    const faultedRedis = {
      get: redis.get.bind(redis),
      set: redis.set.bind(redis),
      eval: async (script: string, count: number, ...args: string[]) => {
        const result = await redis.eval(script, count, ...args);
        if (args[2]?.startsWith("OFFICIAL:")) throw new Error("Lost Redis response");
        return result;
      },
    };
    const route = apiRoute(
      submitSubmissionEndpoint,
      createSubmitSubmissionHandler({ ...fixture.deps, redis: () => faultedRedis }),
    );
    const key = randomUUID();
    await expectApiError(
      await fixture.requestSubmit(fixture.leaderAuth, key, route),
      503,
      "SERVICE_NOT_READY",
    );
    expect(await db.prisma.submission.findFirstOrThrow()).toMatchObject({
      status: "DRAFT",
      currentVersionNo: 1,
      submittedVersionNo: null,
    });
    expect(await db.prisma.submissionVersion.count({ where: { source: "OFFICIAL" } })).toBe(0);
    expect(await db.prisma.submissionLink.findFirstOrThrow()).toMatchObject({
      checkStatus: "PENDING",
    });
    expect((await fixture.requestSubmit(fixture.leaderAuth, key)).status).toBe(200);
    expect(await db.prisma.submissionVersion.count({ where: { source: "OFFICIAL" } })).toBe(1);
  });

  it.each([
    { stage: "reserve", status: 503, code: "SERVICE_NOT_READY" },
    { stage: "reserve-and-release", status: 503, code: "SERVICE_NOT_READY" },
    { stage: "preflight", status: 409, code: "PREFLIGHT_FAILED" },
    { stage: "record", status: 503, code: "SERVICE_NOT_READY" },
  ])("cùng khóa phục hồi sau lỗi Redis ở $stage", async ({ stage, status, code }) => {
    let reachable = stage !== "preflight";
    const fixture = await setupPreflightFixture((url) =>
      Promise.resolve(linkResult(url, reachable ? "PUBLIC_OK" : "PRIVATE")),
    );
    expect((await fixture.saveDraft(0, "Bản đầu")).status).toBe(200);
    const route = apiRoute(
      submitSubmissionEndpoint,
      createSubmitSubmissionHandler({
        ...fixture.deps,
        redis: () => ({
          get: redis.get.bind(redis),
          async set(key, value, expiry, seconds, condition) {
            const result = await redis.set(key, value, expiry, seconds, condition);
            if (stage.startsWith("reserve")) throw new Error("Lost SET response");
            return result;
          },
          eval: (script, count, ...args) =>
            stage === "reserve"
              ? redis.eval(script, count, ...args)
              : Promise.reject(new Error("Redis write unavailable")),
        }),
      }),
    );
    const key = randomUUID();
    const cacheKey = fixture.redisKey(key);
    await expectApiError(await fixture.requestSubmit(fixture.leaderAuth, key, route), status, code);
    expect(await db.prisma.submissionVersion.count({ where: { source: "OFFICIAL" } })).toBe(0);
    reachable = true;
    if (stage === "reserve") {
      expect(await redis.get(cacheKey)).toBeNull();
    } else {
      expect(await redis.get(cacheKey)).toMatch(/^IN_PROGRESS:/);
      const ttl = await redis.ttl(cacheKey);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(60);
      await redis.pexpire(cacheKey, 1);
      await expect.poll(() => redis.exists(cacheKey)).toBe(0);
    }
    expect((await fixture.requestSubmit(fixture.leaderAuth, key)).status).toBe(200);
    expect(await redis.ttl(cacheKey)).toBeGreaterThan(86_390);
    expect(await db.prisma.submissionVersion.count({ where: { source: "OFFICIAL" } })).toBe(1);
  });

  it("lượt đã hết hạn giữ chỗ rollback dù lượt thay thế chưa ghi bản chính thức", async () => {
    const started = [testSignal(), testSignal()] as const;
    const finish = [testSignal(), testSignal()] as const;
    let calls = 0;
    const fixture = await setupPreflightFixture(async (url) => {
      const index = calls++ === 0 ? 0 : 1;
      started[index].resolve();
      await finish[index].promise;
      return linkResult(url);
    });
    expect((await fixture.saveDraft(0, "Bản đầu")).status).toBe(200);
    const key = randomUUID();
    const cacheKey = fixture.redisKey(key);
    const first = fixture.requestSubmit(fixture.leaderAuth, key);
    await started[0].promise;
    await redis.pexpire(cacheKey, 1);
    await expect.poll(() => redis.exists(cacheKey)).toBe(0);
    const replacement = fixture.requestSubmit(fixture.leaderAuth, key);
    try {
      await started[1].promise;
      finish[0].resolve();
      await expectApiError(await first, 503, "SERVICE_NOT_READY");
      expect(await db.prisma.submissionVersion.count({ where: { source: "OFFICIAL" } })).toBe(0);
      expect(await redis.get(cacheKey)).toMatch(/^IN_PROGRESS:/);
    } finally {
      finish[0].resolve();
      finish[1].resolve();
    }
    expect((await replacement).status).toBe(200);
    expect(await db.prisma.submissionVersion.count({ where: { source: "OFFICIAL" } })).toBe(1);
  });

  it("từ chối nộp bản nháp đã đổi sau preflight và giữ bản chính thức trước đó", async () => {
    const fixture = await setupPreflightFixture();
    await expectApiError(
      await fixture.requestSubmit(undefined, undefined, undefined, null),
      400,
      "VALIDATION_ERROR",
    );
    await expectApiError(
      await fixture.requestSubmit(undefined, undefined, undefined, "1.5"),
      400,
      "VALIDATION_ERROR",
    );
    expect((await fixture.saveDraft(0, "Bản Trưởng nhóm đã xem")).status).toBe(200);
    const preflight = await fixture.requestPreflight();
    expect(preflight.status).toBe(200);
    expect(await preflight.json()).toMatchObject({ checkedVersion: 1, passed: true });
    expect((await fixture.requestSubmit()).status).toBe(200);
    expect((await fixture.saveDraft(1, "Bản thành viên vừa đổi", REPLACEMENT_URL)).status).toBe(
      200,
    );

    const key = randomUUID();
    const rejected = await fixture.requestSubmit(fixture.leaderAuth, key);
    expect(rejected.status).toBe(409);
    expect(await rejected.json()).toMatchObject({
      errorCode: "CONFLICT",
      details: { expectedVersion: 1, currentVersion: 3 },
    });
    expect(await db.prisma.submission.findFirstOrThrow()).toMatchObject({ submittedVersionNo: 2 });
    expect(
      await db.prisma.submissionVersion.findMany({ where: { source: "OFFICIAL" } }),
    ).toMatchObject([
      {
        versionNo: 2,
        content: {
          fields: { problem: "Bản Trưởng nhóm đã xem" },
          linksSnapshot: [{ url: PUBLIC_URL }],
        },
      },
    ]);

    const rechecked = await fixture.requestPreflight();
    expect(await rechecked.json()).toMatchObject({ checkedVersion: 3, passed: true });
    const accepted = await fixture.requestSubmit(fixture.leaderAuth, key, undefined, 3);
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toMatchObject({ submittedVersion: 4 });
  });
});

const responseSchema = z.object({ fileId: z.uuid(), scanStatus: z.literal("PENDING") });

const FILE_TEST_ENDPOINT = process.env.T083_TEST_S3_ENDPOINT;
const SCAN_TEST_REDIS_URL = process.env.T084_TEST_REDIS_URL;
const PDF = "%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n";
const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
// PPTX tối giản chứa đúng mẫu thử EICAR 68 byte trong mục eicar.com.
const EICAR_PPTX = new Uint8Array(
  Buffer.from(
    "UEsDBBQAAAAIAAt0lF1m6Z2qmwAAAOEAAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbF2PsQ7CMAxE" +
      "f6XKiogRAwNqu7ADAz9gpS5ExI6VmKr8PSoswHg63Xu69vJUqs3MSWrnbma6B6jhRozVZyWZOY25MFr1uVxBMdzxSrDdbHYQ" +
      "shiJrW1huL49TVRKHKg5Y7EjMnUOVA20UCUxtJjFz5xcc/gsF3nnUDXF8G5hkuFPu87jGAMNOTyYxPw3jNNP9IxRVosA+hbez" +
      "/oXUEsDBBQAAAAIAAt0lF3FqL4nSwAAAFYAAAAUAAAAcHB0L3ByZXNlbnRhdGlvbi54bWxNyzsOgCAMANCrGA5giYMDUe/Sm" +
      "Cok9BPageO7+vZ3WLFBThIYTWWZ3MWLnalGWAHwuxKjr2okk/ujgzF81fHC/3GHLecdGJskuD5QSwMEFAAAAAgAC3SUXTzP" +
      "UWhGAAAARAAAAAkAAABlaWNhci5jb22LMPVXDFB1cAyINokJiIowNdEIiNM0d3bWNK9VcfV0dgzSDQ5x9HNxDHLRdfQL8" +
      "QzzDAoN1g1xDQ7RdfP0cVVU8dD20AIAUEsBAhQAFAAAAAgAC3SUXWbpnaqbAAAA4QAAABMAAAAAAAAAAAAAAIABAAAAAFtD" +
      "b250ZW50X1R5cGVzXS54bWxQSwECFAAUAAAACAALdJRdxai+J0sAAABWAAAAFAAAAAAAAAAAAAAAgAHMAAAAcHB0L3ByZX" +
      "NlbnRhdGlvbi54bWxQSwECFAAUAAAACAALdJRdPM9RaEYAAABEAAAACQAAAAAAAAAAAAAAgAFJAQAAZWljYXIuY29tUEsFB" +
      "gAAAAADAAMAugAAALYBAAAAAA==",
    "base64",
  ),
);

describe.skipIf(!FILE_TEST_ENDPOINT)("T-083: API-37/38 trên PostgreSQL, Redis và MinIO", () => {
  const storage = () => createObjectStorage({ ...process.env, S3_ENDPOINT: FILE_TEST_ENDPOINT });

  afterEach(async () => {
    const events = await db.prisma.outboxEvent.findMany({
      where: { eventType: SUBMISSION_FILE_CLEANUP },
    });
    const store = storage();
    await Promise.all(
      events.map(({ payload }) =>
        store.delete(submissionFileCleanupSchema.parse(payload).storageKey),
      ),
    );
  });

  async function setup(store = storage()) {
    const fixture = await setupPreflightFixture();
    const deps = { ...fixture.deps, storage: () => store };
    const post = createUploadSubmissionFileRoute(deps);
    const get = createDownloadSubmissionFileRoute(deps);
    const remove = createDeleteSubmissionFileRoute(deps);
    const url = WEB_ORIGIN + "/api/v1/submissions/" + fixture.submissionId + "/files";

    function upload(
      bytes: string | Uint8Array<ArrayBuffer> = PDF,
      name = "Bài dự thi.pdf",
      auth = fixture.memberAuth,
      handler = post,
    ) {
      const body = new FormData();
      const type = name.endsWith(".pptx") ? PPTX_MIME : "application/pdf";
      body.set("file", new File([bytes], name, { type }));
      const headers = new Headers(auth.headers);
      headers.delete("content-type");
      return handler(new Request(url, { method: "POST", headers, body }), {
        params: Promise.resolve({ submissionId: fixture.submissionId }),
      });
    }

    function fileRequest(
      method: "GET" | "DELETE",
      fileId: string,
      auth = fixture.memberAuth,
      handler = method === "GET" ? get : remove,
    ) {
      return handler(new Request(url + "/" + fileId, { method, headers: auth.headers }), {
        params: Promise.resolve({ submissionId: fixture.submissionId, fileId }),
      });
    }

    async function uploadPdf() {
      const response = await upload();
      expect(response.status).toBe(201);
      const result: unknown = await response.json();
      const { fileId } = responseSchema.parse(result);
      return db.prisma.submissionFile.findUniqueOrThrow({ where: { id: fileId } });
    }

    return { ...fixture, deps, upload, fileRequest, uploadPdf };
  }

  it("adapter T-019 đọc lại key có dấu và ký tự RFC 3986 do kho S3 dùng chung lưu", async () => {
    const store = storage();
    const config = readS3StorageConfig({ ...process.env, S3_ENDPOINT: FILE_TEST_ENDPOINT });
    const key = "rules/" + randomUUID() + "/Thể lệ (bản 1)! 100%.pdf";
    try {
      await store.put(key, Buffer.from(PDF), "application/pdf");
      const bytes = await getS3ObjectBytes(key, config);
      expect(new TextDecoder().decode(bytes ?? undefined)).toBe(PDF);
    } finally {
      await store.delete(key);
    }
    expect(await getS3ObjectBytes(key, config)).toBeNull();
  });

  it.skipIf(!SCAN_TEST_REDIS_URL || !process.env.SUBMISSION_CLAMAV_HOST)(
    "T-084: API-37, Worker BullMQ, ClamAV và API-38 chạy với hạ tầng thật",
    async () => {
      const fixture = await setup();
      const clean = await fixture.uploadPdf();
      const eicarResponse = await fixture.upload(EICAR_PPTX, "EICAR-test.pptx");
      expect(eicarResponse.status).toBe(201);
      const { fileId: infectedId } = responseSchema.parse(await eicarResponse.json());
      await expectApiError(await fixture.fileRequest("GET", clean.id), 404, "NOT_FOUND");
      await expectApiError(await fixture.fileRequest("GET", infectedId), 404, "NOT_FOUND");
      expect(
        await db.prisma.outboxEvent.count({ where: { eventType: SUBMISSION_FILE_SCAN } }),
      ).toBe(2);

      const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
      databaseUrl.searchParams.set("schema", db.schemaName);
      const workerDir = fileURLToPath(new URL("../../../worker/", import.meta.url));
      const child = spawn(
        process.execPath,
        ["--import", "./node_modules/tsx/dist/loader.mjs", "src/index.ts"],
        {
          cwd: workerDir,
          env: {
            ...process.env,
            NODE_ENV: "test",
            DATABASE_URL: databaseUrl.toString(),
            REDIS_URL: SCAN_TEST_REDIS_URL,
            S3_ENDPOINT: FILE_TEST_ENDPOINT,
            WORKER_HEALTH_PORT: process.env.T084_TEST_WORKER_PORT ?? "14084",
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      let workerOutput = "";
      const appendOutput = (chunk: Buffer) => {
        workerOutput = (workerOutput + chunk.toString("utf8")).slice(-8000);
      };
      child.stdout.on("data", appendOutput);
      child.stderr.on("data", appendOutput);
      child.once("error", (error) => {
        workerOutput += error.message;
      });
      const closed = new Promise<void>((resolve) => child.once("close", () => resolve()));
      try {
        await vi.waitFor(
          async () => {
            expect(child.exitCode, workerOutput).toBeNull();
            const files = await db.prisma.submissionFile.findMany({
              where: { id: { in: [clean.id, infectedId] } },
              select: { id: true, scanStatus: true },
            });
            expect(files, workerOutput).toEqual(
              expect.arrayContaining([
                { id: clean.id, scanStatus: "CLEAN" },
                { id: infectedId, scanStatus: "INFECTED" },
              ]),
            );
          },
          { timeout: 60_000, interval: 250 },
        );
        await expectApiError(await fixture.fileRequest("GET", infectedId), 404, "NOT_FOUND");
        await expectApiError(
          await fixture.fileRequest("GET", clean.id, fixture.outsiderAuth),
          404,
          "NOT_FOUND",
        );
        const download = await fixture.fileRequest("GET", clean.id);
        expect(download.status).toBe(200);
        expect(download.headers.get("Content-Disposition")).toMatch(/^attachment;/);
        expect(download.headers.get("X-Content-Type-Options")).toBe("nosniff");
        expect(await download.text()).toBe(PDF);
      } finally {
        child.kill();
        await closed;
      }
    },
    70_000,
  );

  it("kiểm tra quyền, CSRF, định dạng, kích thước và hạn trước khi ghi object", async () => {
    const fixture = await setup();
    const { upload, outsiderAuth, memberAuth, setNow } = fixture;
    await expectApiError(await upload("PDF giả", "fake.pdf", outsiderAuth), 404, "NOT_FOUND");
    await expectApiError(
      await upload(PDF, "file.pdf", {
        ...memberAuth,
        headers: {
          ...memberAuth.headers,
          [CSRF_HEADER]: "",
        },
      }),
      403,
      "CSRF_INVALID",
    );
    await expectApiError(await upload("PDF giả", "fake.pdf"), 400, "INVALID_FILE_TYPE");

    vi.stubEnv("SUBMISSION_FILE_MAX_BYTES", "16");
    try {
      await expectApiError(await upload(), 400, "FILE_TOO_LARGE");
    } finally {
      vi.unstubAllEnvs();
    }

    await db.prisma.submission.update({
      where: { id: fixture.submissionId },
      data: { status: "LINK_FIX_REQUIRED" },
    });
    await expectApiError(await upload(), 409, "CONFLICT");
    await db.prisma.submission.update({
      where: { id: fixture.submissionId },
      data: { status: "DRAFT" },
    });
    setNow(new Date(DEADLINE.getTime() + 1));
    const authAtDeadline = await loginAs(fixture.member, DEADLINE);
    await expectApiError(await upload(PDF, "late.pdf", authAtDeadline), 409, "DEADLINE_PASSED");
    expect(await db.prisma.submissionFile.count()).toBe(0);
    expect(
      await db.prisma.outboxEvent.count({ where: { eventType: SUBMISSION_FILE_CLEANUP } }),
    ).toBe(0);
  });

  it("giới hạn 5 tệp khi hai thành viên tải đồng thời", async () => {
    const fixture = await setup();
    for (let count = 0; count < 4; count++) await fixture.uploadPdf();
    const results = await Promise.all([
      fixture.upload(),
      fixture.upload(PDF, "leader.pdf", fixture.leaderAuth),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 400]);
    const rejected = results.find(({ status }) => status === 400);
    expect(await rejected?.json()).toMatchObject({ errorCode: "FILE_TOO_LARGE" });
    expect(await db.prisma.submissionFile.count()).toBe(5);
  });

  it("lưu metadata và key ngẫu nhiên, chỉ tải CLEAN và xóa cả object lẫn metadata", async () => {
    const fixture = await setup();
    const { fileRequest, uploadPdf, outsiderAuth } = fixture;
    const file = await uploadPdf();
    const second = await uploadPdf();
    expect(second.storageKey).not.toBe(file.storageKey);
    expect(file.id).toMatch(UUID_V7);
    expect(file).toMatchObject({
      submissionId: fixture.submissionId,
      uploadedById: fixture.member.id,
      originalName: "Bài dự thi.pdf",
      mimeType: "application/pdf",
      scanStatus: "PENDING",
      sizeBytes: BigInt(Buffer.byteLength(PDF)),
      sha256: createHash("sha256").update(PDF).digest("hex"),
    });
    expect(file.storageKey).toMatch(/^submissions\/[0-9a-f-]{36}$/);
    const downloaded = await storage().get(file.storageKey);
    expect(await new Response(downloaded).text()).toBe(PDF);
    await expectApiError(await fileRequest("GET", file.id), 404, "NOT_FOUND");
    await db.prisma.submissionFile.update({
      where: { id: file.id },
      data: { scanStatus: "INFECTED" },
    });
    await expectApiError(await fileRequest("GET", file.id), 404, "NOT_FOUND");
    await db.prisma.submissionFile.update({
      where: { id: file.id },
      data: { scanStatus: "CLEAN" },
    });
    await expectApiError(await fileRequest("GET", file.id, outsiderAuth), 404, "NOT_FOUND");
    await expectApiError(await fileRequest("DELETE", file.id, outsiderAuth), 404, "NOT_FOUND");
    const response = await fileRequest("GET", file.id);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toBe(
      "attachment; filename*=UTF-8''B%C3%A0i%20d%E1%BB%B1%20thi.pdf",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).toBe(PDF);
    expect((await fileRequest("DELETE", file.id)).status).toBe(204);
    expect(await db.prisma.submissionFile.findUnique({ where: { id: file.id } })).toBeNull();
    await expect(storage().get(file.storageKey)).rejects.toMatchObject({ status: 404 });
  });

  it("trả 404 khi object CLEAN đã biến mất khỏi kho", async () => {
    const fixture = await setup();
    const file = await fixture.uploadPdf();
    await db.prisma.submissionFile.update({
      where: { id: file.id },
      data: { scanStatus: "CLEAN" },
    });
    await storage().delete(file.storageKey);

    await expectApiError(await fixture.fileRequest("GET", file.id), 404, "NOT_FOUND");
  });

  it("T-083: cố vấn chỉ tải bản chính thức theo đúng đội, vòng và lịch còn hiệu lực", async () => {
    const f = await setup();
    const { outsider, competition, round, team, leader, organizer } = f;
    const file = await f.uploadPdf();
    await f.saveDraft(0, "Hồ sơ chính thức");
    await db.prisma.submissionFile.update({
      where: { id: file.id },
      data: { scanStatus: "CLEAN" },
    });
    expect((await f.requestSubmit()).status).toBe(200);
    const get = () => f.fileRequest("GET", file.id, f.outsiderAuth);
    const denied = async () => expectApiError(await get(), 404, "NOT_FOUND");
    const slot = await db.prisma.mentorSlot.create({
      data: {
        competitionId: competition.id,
        mentorId: outsider.id,
        startsAt: NOW,
        endsAt: new Date(NOW.getTime() + 3600000),
      },
    });
    const booking = await db.prisma.mentorBooking.create({
      data: { slotId: slot.id, teamId: team.id, roundId: round.id, bookedById: leader.id },
    });
    await denied();
    const invitation = await db.prisma.invitation.create({
      data: {
        kind: "MENTOR",
        competitionId: competition.id,
        invitedById: organizer.id,
        acceptedById: outsider.id,
        acceptedAt: NOW,
        email: outsider.email,
        tokenHash: createHash("sha256").update(randomUUID()).digest("hex"),
        status: "ACCEPTED",
      },
    });
    expect(await (await get()).text()).toBe(PDF);
    await expectApiError(await f.fileRequest("DELETE", file.id, f.outsiderAuth), 404, "NOT_FOUND");
    const other = await db.prisma.team.create({
      data: {
        competitionId: competition.id,
        name: "Đội khác",
        source: "DIRECT",
        status: "RECRUITING",
      },
    });
    const next = await db.prisma.round.create({
      data: {
        competitionId: competition.id,
        name: "Vòng khác",
        seq: 2,
        status: "OPEN",
        opensAt: round.opensAt,
        submissionDeadline: round.submissionDeadline,
      },
    });
    const changeBooking = (data: { teamId?: string; roundId?: string; status?: string }) =>
      db.prisma.mentorBooking.update({ where: { id: booking.id }, data });
    const changeSlot = (data: { roundId?: string; isCancelled?: boolean }) =>
      db.prisma.mentorSlot.update({ where: { id: slot.id }, data });
    await changeBooking({ teamId: other.id });
    await denied();
    await changeBooking({ teamId: team.id, roundId: next.id });
    await denied();
    await changeBooking({ roundId: round.id, status: "CANCELLED" });
    await denied();
    await changeBooking({ status: "DONE" });
    await changeSlot({ roundId: next.id });
    await denied();
    await changeSlot({ roundId: round.id, isCancelled: true });
    await denied();
    await changeSlot({ isCancelled: false });
    expect(await (await get()).text()).toBe(PDF);
    await db.prisma.invitation.update({
      where: { id: invitation.id },
      data: { status: "REVOKED", revokedAt: NOW, revokedById: organizer.id },
    });
    await denied();
  });

  it("BTC chỉ tải được tệp của cuộc thi mình quản lý, xét theo vai trò của cuộc thi", async () => {
    const fixture = await setup();
    const { fileRequest, uploadPdf, requestSubmit, saveDraft, organizer, unit, competition } =
      fixture;
    const file = await uploadPdf();
    expect((await saveDraft(0, "Hồ sơ chính thức")).status).toBe(200);
    await db.prisma.submissionFile.update({
      where: { id: file.id },
      data: { scanStatus: "CLEAN" },
    });
    expect((await requestSubmit()).status).toBe(200);
    const auth = await loginAs(organizer);
    const unitMember = { organizerUnitId: unit.id, userId: organizer.id };
    const competitionMember = { competitionId: competition.id, userId: organizer.id };

    await db.prisma.organizerMember.create({ data: { ...unitMember, role: "COLLABORATOR" } });
    await expectApiError(await fileRequest("GET", file.id, auth), 404, "NOT_FOUND");

    await db.prisma.organizerMember.delete({
      where: { organizerUnitId_userId: unitMember },
    });
    await db.prisma.competitionOrganizer.create({
      data: { ...competitionMember, role: "COLLABORATOR" },
    });
    const download = await fileRequest("GET", file.id, auth);
    expect(download.status).toBe(200);
    await download.body?.cancel();

    await db.prisma.competitionOrganizer.update({
      where: { competitionId_userId: competitionMember },
      data: { revokedAt: NOW },
    });
    await expectApiError(await fileRequest("GET", file.id, auth), 404, "NOT_FOUND");
  });

  it("T-058: chặn nộp khi PENDING, giữ cả manifest cũ và không cho BTC/Giám khảo tải tệp chưa nộp", async () => {
    const fixture = await setup();
    const {
      fileRequest,
      uploadPdf,
      requestSubmit,
      saveDraft,
      organizer,
      unit,
      outsider,
      round,
      competition,
    } = fixture;
    const file = await uploadPdf();
    expect((await saveDraft(0, "Hồ sơ chính thức")).status).toBe(200);
    await expectApiError(await requestSubmit(), 409, "PREFLIGHT_FAILED");
    await db.prisma.submissionFile.update({
      where: { id: file.id },
      data: { scanStatus: "CLEAN" },
    });
    expect((await requestSubmit()).status).toBe(200);

    await db.prisma.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
    });
    const assignment = await db.prisma.judgeAssignment.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        submissionId: fixture.submissionId,
        judgeId: outsider.id,
        assignedById: organizer.id,
      },
    });
    await expectApiError(await fileRequest("GET", file.id, fixture.outsiderAuth), 404, "NOT_FOUND");
    const invitation = await db.prisma.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId: competition.id,
        invitedById: organizer.id,
        acceptedById: outsider.id,
        acceptedAt: NOW,
        email: outsider.email,
        tokenHash: createHash("sha256").update(randomUUID()).digest("hex"),
        status: "ACCEPTED",
      },
    });
    const organizerAuth = await loginAs(organizer);
    const assigned = await fileRequest("GET", file.id, fixture.outsiderAuth);
    expect(assigned.status).toBe(200);
    await assigned.body?.cancel();
    const organizerDownload = await fileRequest("GET", file.id, organizerAuth);
    expect(organizerDownload.status).toBe(200);
    await organizerDownload.body?.cancel();
    await db.prisma.judgeAssignment.update({
      where: { id: assignment.id },
      data: { status: "REPLACED" },
    });
    await expectApiError(await fileRequest("GET", file.id, fixture.outsiderAuth), 404, "NOT_FOUND");
    await db.prisma.judgeAssignment.update({
      where: { id: assignment.id },
      data: { status: "ASSIGNED" },
    });
    await db.prisma.invitation.update({
      where: { id: invitation.id },
      data: { status: "REVOKED", revokedAt: NOW, revokedById: organizer.id },
    });
    await expectApiError(await fileRequest("GET", file.id, fixture.outsiderAuth), 404, "NOT_FOUND");
    await expectApiError(await fileRequest("DELETE", file.id, organizerAuth), 404, "NOT_FOUND");

    const draft = await uploadPdf();
    await db.prisma.submissionFile.update({
      where: { id: draft.id },
      data: { scanStatus: "CLEAN" },
    });
    await expectApiError(await fileRequest("GET", draft.id, organizerAuth), 404, "NOT_FOUND");

    await db.prisma.submissionVersion.create({
      data: {
        submissionId: fixture.submissionId,
        source: "LINK_FIX",
        versionNo: 3,
        createdById: fixture.leader.id,
        content: {
          linksSnapshot: [],
          filesSnapshot: [
            {
              fileId: draft.id,
              objectKey: draft.storageKey,
              sha256: draft.sha256,
              originalName: draft.originalName,
            },
          ],
        },
      },
    });
    expect((await fileRequest("DELETE", draft.id)).status).toBe(204);
    const kept = await db.prisma.submissionFile.findUniqueOrThrow({ where: { id: draft.id } });
    expect(kept.removedAt).toEqual(NOW);
    expect(await new Response(await storage().get(kept.storageKey)).text()).toBe(PDF);
  });

  it("thay tệp sau khi đã nộp: lần nộp sau chỉ có tệp mới, lần nộp cũ giữ tệp cũ (QT7, T-117)", async () => {
    const fixture = await setup();
    const markClean = () => db.prisma.submissionFile.updateMany({ data: { scanStatus: "CLEAN" } });
    const oldFiles = [];
    for (let i = 0; i < 5; i += 1) oldFiles.push(await fixture.uploadPdf());
    await markClean();
    expect((await fixture.saveDraft(0, "Bản đầu")).status).toBe(200);
    expect((await fixture.requestSubmit()).status).toBe(200);
    await expectApiError(await fixture.upload(), 400, "FILE_TOO_LARGE");

    for (const { id } of oldFiles) {
      expect((await fixture.fileRequest("DELETE", id)).status).toBe(204);
    }
    await expectApiError(await fixture.fileRequest("DELETE", oldFiles[0]!.id), 404, "NOT_FOUND");
    const replacement = await fixture.uploadPdf();
    await markClean();
    expect((await fixture.requestSubmit()).status).toBe(200);

    const official = await db.prisma.submissionVersion.findMany({
      where: { submissionId: fixture.submissionId, source: "OFFICIAL" },
      orderBy: { versionNo: "asc" },
    });
    const fileIds = official.map(({ content }) =>
      (content as { filesSnapshot: { fileId: string }[] }).filesSnapshot.map((f) => f.fileId),
    );
    expect(fileIds).toEqual([oldFiles.map(({ id }) => id).sort(), [replacement.id]]);
    const { competition, organizer, outsider, round, submissionId } = fixture;
    await db.prisma.competitionOrganizer.create({
      data: { competitionId: competition.id, userId: organizer.id, role: "COLLABORATOR" },
    });
    for (const auth of [fixture.memberAuth, await loginAs(organizer)]) {
      const oldDownload = await fixture.fileRequest("GET", oldFiles[0]!.id, auth);
      expect(oldDownload.status).toBe(200);
      await oldDownload.body?.cancel();
    }

    await db.prisma.judgeAssignment.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        submissionId,
        judgeId: outsider.id,
        assignedById: organizer.id,
      },
    });
    await db.prisma.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId: competition.id,
        invitedById: organizer.id,
        acceptedById: outsider.id,
        acceptedAt: NOW,
        email: outsider.email,
        tokenHash: createHash("sha256").update(randomUUID()).digest("hex"),
        status: "ACCEPTED",
      },
    });
    const current = await fixture.fileRequest("GET", replacement.id, fixture.outsiderAuth);
    expect(current.status).toBe(200);
    await current.body?.cancel();
    await expectApiError(
      await fixture.fileRequest("GET", oldFiles[0]!.id, fixture.outsiderAuth),
      404,
      "NOT_FOUND",
    );
  });

  it("ghi ý định dọn tệp trước khi PUT và giữ lại khi PostgreSQL từ chối metadata", async () => {
    const fixture = await setup();
    const schema = quoteSqlIdentifier(db.schemaName);
    await db.prisma.$executeRawUnsafe(
      "ALTER TABLE " + schema + ".submission_files ADD CONSTRAINT t083_fail_insert CHECK (false)",
    );
    try {
      await expectApiError(await fixture.upload(), 500, "INTERNAL_ERROR");
      expect(await db.prisma.submissionFile.count()).toBe(0);
      const event = await db.prisma.outboxEvent.findFirstOrThrow({
        where: { aggregateId: fixture.submissionId, eventType: SUBMISSION_FILE_CLEANUP },
      });
      expect(event.status).toBe("PENDING");
      const { storageKey } = submissionFileCleanupSchema.parse(event.payload);
      const orphan = await storage().get(storageKey);
      expect(await new Response(orphan).text()).toBe(PDF);
    } finally {
      await db.prisma.$executeRawUnsafe(
        "ALTER TABLE " + schema + ".submission_files DROP CONSTRAINT t083_fail_insert",
      );
    }
  });

  it("giữ cả metadata và object khi PostgreSQL từ chối giao dịch xóa", async () => {
    const fixture = await setup();
    const file = await fixture.uploadPdf();
    const schema = quoteSqlIdentifier(db.schemaName);
    await db.prisma.$executeRawUnsafe(
      `ALTER TABLE ${schema}.outbox_events ADD CONSTRAINT t083_fail_delete
      CHECK (idempotency_key NOT LIKE 'submission-file:delete:%')`,
    );
    try {
      await expectApiError(await fixture.fileRequest("DELETE", file.id), 500, "INTERNAL_ERROR");
      expect(await db.prisma.submissionFile.findUnique({ where: { id: file.id } })).toEqual(file);
      const object = await storage().get(file.storageKey);
      expect(await new Response(object).text()).toBe(PDF);
    } finally {
      await db.prisma.$executeRawUnsafe(
        `ALTER TABLE ${schema}.outbox_events DROP CONSTRAINT t083_fail_delete`,
      );
    }
  });

  it("lỗi PutObject giữ ý định phục hồi, lỗi DeleteObject không để metadata trỏ đến object đã mất", async () => {
    const store = storage();
    const fixture = await setup(store);
    const invalidBucket = createObjectStorage({
      ...process.env,
      S3_ENDPOINT: FILE_TEST_ENDPOINT,
      S3_BUCKET: "t083-missing-" + randomUUID(),
    });
    const badDeps = { ...fixture.deps, storage: () => invalidBucket };
    const badPost = createUploadSubmissionFileRoute(badDeps);
    await expectApiError(
      await fixture.upload(PDF, "test.pdf", fixture.memberAuth, badPost),
      500,
      "INTERNAL_ERROR",
    );
    expect(await db.prisma.submissionFile.count()).toBe(0);
    const file = await fixture.uploadPdf();

    const failures = createDeleteSubmissionFileRoute({
      ...fixture.deps,
      storage: () => ({ ...store, delete: () => Promise.reject(new Error("MinIO unavailable")) }),
    });
    await expectApiError(
      await fixture.fileRequest("DELETE", file.id, fixture.memberAuth, failures),
      500,
      "INTERNAL_ERROR",
    );
    expect(await db.prisma.submissionFile.findUnique({ where: { id: file.id } })).toBeNull();
    expect(
      await db.prisma.outboxEvent.findUnique({
        where: { idempotencyKey: "submission-file:delete:" + file.id },
      }),
    ).toMatchObject({ status: "PENDING" });
    const beforeRetry = await store.get(file.storageKey);
    expect(await new Response(beforeRetry).text()).toBe(PDF);
    expect((await fixture.fileRequest("DELETE", file.id)).status).toBe(204);
    await expect(store.get(file.storageKey)).rejects.toMatchObject({ status: 404 });
  });

  it("API-35 chờ PUT cùng khóa và thấy file PENDING trước khi chốt manifest", async () => {
    const store = storage();
    const stored = testSignal();
    const proceed = testSignal();
    const fixture = await setup({
      ...store,
      async put(key, data, mime) {
        await store.put(key, data, mime);
        stored.resolve();
        await proceed.promise;
      },
    });
    expect((await fixture.saveDraft(0, "Nháp")).status).toBe(200);
    const uploading = fixture.upload();
    await stored.promise;
    const submitting = fixture.requestSubmit();
    try {
      const count = await db.prisma.submissionVersion.count({ where: { source: "OFFICIAL" } });
      expect(count).toBe(0);
    } finally {
      proceed.resolve();
    }
    expect((await uploading).status).toBe(201);
    await expectApiError(await submitting, 409, "PREFLIGHT_FAILED");
  });
});

describe("T-088: API-36 sửa đúng đường dẫn chính thức", () => {
  async function setupRepair(verifyLink = (url: string) => Promise.resolve(linkResult(url))) {
    const fixture = await setupPreflightFixture();
    expect((await fixture.saveDraft(0, "Nội dung chính thức")).status).toBe(200);
    const storedLink = await db.prisma.submissionLink.findFirstOrThrow();
    const file = await db.prisma.submissionFile.create({
      data: {
        submissionId: fixture.submissionId,
        storageKey: "official.pdf",
        originalName: "official.pdf",
        mimeType: "application/pdf",
        sizeBytes: 200,
        sha256: "b".repeat(64),
        uploadedById: fixture.leader.id,
        scanStatus: "CLEAN",
      },
    });
    expect((await fixture.requestSubmit()).status).toBe(200);
    expect((await fixture.saveDraft(1, "Bản nháp mới", REPLACEMENT_URL)).status).toBe(200);
    const official = await db.prisma.submissionVersion.findUniqueOrThrow({
      where: { submissionId_versionNo: { submissionId: fixture.submissionId, versionNo: 2 } },
    });
    const deadline = new Date(NOW.getTime() + 86_400_000);
    const blocked = {
      linkId: storedLink.id,
      fieldKey: storedLink.fieldKey,
      url: PUBLIC_URL,
      checkStatus: "PRIVATE",
      failureReason: "GOOGLE_LOGIN_REQUIRED",
      checkedAt: NOW.toISOString(),
    };
    const route = apiRoute(
      fixSubmissionLinkEndpoint,
      createFixSubmissionLinkHandler({ ...fixture.deps, verifyLink }),
    );
    async function openWindow() {
      await db.prisma.submission.update({
        where: { id: fixture.submissionId },
        data: {
          status: "LINK_FIX_REQUIRED",
          officialLinkCheck: { version: 2, links: [blocked] },
          linkFixDeadline: deadline,
        },
      });
    }
    function repair(
      body: object = { url: REPLACEMENT_URL },
      auth = fixture.leaderAuth,
      linkId = storedLink.id,
    ) {
      return route(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${fixture.submissionId}/links/${linkId}`, {
          method: "PUT",
          headers: auth.headers,
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ submissionId: fixture.submissionId, linkId }) },
      );
    }
    return { ...fixture, file, official, storedLink, deadline, blocked, openWindow, repair };
  }

  it("giữ bản nháp, tệp và manifest cũ khi tạo LINK_FIX, kể cả khi dòng nháp bị xóa", async () => {
    const fixture = await setupRepair();
    await fixture.openWindow();
    await db.prisma.submissionLink.delete({ where: { id: fixture.storedLink.id } });
    fixture.setNow(fixture.deadline);

    const detail = await buildRoutes({ now: fixture.deps.now }).getSub(
      new Request(
        `${WEB_ORIGIN}/api/v1/teams/${fixture.team.id}/rounds/${fixture.round.id}/submission`,
        {
          headers: fixture.memberAuth.headers,
        },
      ),
      { params: Promise.resolve({ teamId: fixture.team.id, roundId: fixture.round.id }) },
    );
    expect(await detail.json()).toMatchObject({
      fields: { problem: "Bản nháp mới" },
      links: [],
      linkFixLinks: [fixture.blocked],
    });
    const response = await fixture.repair();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: "SUBMITTED",
      submittedVersion: 4,
      linkFixDeadline: null,
      link: { linkId: fixture.storedLink.id, checkStatus: "PUBLIC_OK", url: REPLACEMENT_URL },
    });
    const saved = await db.prisma.submission.findUniqueOrThrow({
      where: { id: fixture.submissionId },
      include: { versions: { orderBy: { versionNo: "asc" } } },
    });
    expect(saved).toMatchObject({
      currentVersionNo: 3,
      submittedVersionNo: 4,
      submittedAt: fixture.official.createdAt,
      submittedById: fixture.leader.id,
    });
    expect(saved.versions[1]).toEqual(fixture.official);
    expect(saved.versions[3]).toMatchObject({
      source: "LINK_FIX",
      content: {
        fields: { problem: "Nội dung chính thức" },
        filesSnapshot: [
          {
            fileId: fixture.file.id,
            objectKey: fixture.file.storageKey,
            sha256: fixture.file.sha256,
            originalName: fixture.file.originalName,
          },
        ],
        linksSnapshot: [{ linkId: fixture.storedLink.id, fieldKey: "deck", url: REPLACEMENT_URL }],
      },
    });
    expect(await db.prisma.auditLog.count({ where: { action: "SUBMISSION_LINK_FIXED" } })).toBe(1);
  });

  it("kiểm quyền, CSRF, body, trạng thái, phạm vi và hạn trước khi kiểm tra mạng", async () => {
    const fixture = await setupRepair(() => {
      throw new Error("Không được kiểm tra URL của yêu cầu không hợp lệ");
    });
    await expectApiError(await fixture.repair(), 409, "CONFLICT");
    await fixture.openWindow();
    await expectApiError(await fixture.repair({}, fixture.leaderAuth), 400, "VALIDATION_ERROR");
    await expectApiError(
      await fixture.repair(undefined, fixture.memberAuth),
      403,
      "NOT_TEAM_LEADER",
    );
    await expectApiError(await fixture.repair(undefined, fixture.outsiderAuth), 404, "NOT_FOUND");
    await expectApiError(
      await fixture.repair(undefined, fixture.leaderAuth, randomUUID()),
      409,
      "CONFLICT",
    );
    await expectApiError(
      await fixture.repair({ url: REPLACEMENT_URL, fields: {} }),
      409,
      "CONFLICT",
    );
    await expectApiError(
      await fixture.repair(undefined, {
        ...fixture.leaderAuth,
        headers: { ...fixture.leaderAuth.headers, [CSRF_HEADER]: "" },
      }),
      403,
      "CSRF_INVALID",
    );
    fixture.setNow(new Date(fixture.deadline.getTime() + 1));
    await expectApiError(await fixture.repair(), 409, "LINK_FIX_WINDOW_CLOSED");
    expect(await db.prisma.submissionVersion.count({ where: { source: "LINK_FIX" } })).toBe(0);
  });

  it("giữ nguyên bản chính thức khi URL thay thế riêng tư hoặc tên miền bị chặn", async () => {
    const fixture = await setupRepair((url) =>
      Promise.resolve(
        url.startsWith("http:")
          ? { ...linkResult(url, "PRIVATE"), checkStatus: "BLOCKED_DOMAIN" }
          : linkResult(url, "PRIVATE"),
      ),
    );
    await fixture.openWindow();
    await expectApiError(await fixture.repair(), 409, "LINK_NOT_PUBLIC");
    await expectApiError(
      await fixture.repair({ url: "http://example.test" }),
      400,
      "LINK_DOMAIN_NOT_ALLOWED",
    );
    expect(
      await db.prisma.submission.findUniqueOrThrow({ where: { id: fixture.submissionId } }),
    ).toMatchObject({
      submittedVersionNo: 2,
      status: "LINK_FIX_REQUIRED",
      linkFixDeadline: fixture.deadline,
    });
  });

  it("chỉ một yêu cầu đồng thời thành công với cùng một linkId", async () => {
    const checked = testSignal();
    let calls = 0;
    const fixture = await setupRepair(async (url) => {
      if (++calls === 2) checked.resolve();
      await checked.promise;
      return linkResult(url);
    });
    await fixture.openWindow();
    const responses = await Promise.all([
      fixture.repair(),
      fixture.repair({ url: "https://drive.google.com/file/d/another" }),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await db.prisma.submissionVersion.count({ where: { source: "LINK_FIX" } })).toBe(1);
  });

  it("giữ cửa sổ cho các liên kết chưa sửa và không mở lại URL đã đạt", async () => {
    const f = await setupRepair();
    await f.openWindow();
    const second = { ...f.blocked, linkId: randomUUID(), fieldKey: "demo" };
    const publicLink = {
      ...f.blocked,
      linkId: randomUUID(),
      fieldKey: "repo",
      checkStatus: "PUBLIC_OK",
      failureReason: null,
    };
    await db.prisma.submissionVersion.create({
      data: {
        submissionId: f.submissionId,
        source: "OFFICIAL",
        versionNo: 4,
        createdById: f.leader.id,
        content: {
          filesSnapshot: [],
          fields: { problem: "Bản chốt mới nhất" },
          linksSnapshot: [f.blocked, second, publicLink].map(({ linkId, fieldKey, url }) => ({
            linkId,
            fieldKey,
            url,
          })),
        },
      },
    });
    await db.prisma.submission.update({
      where: { id: f.submissionId },
      data: {
        officialLinkCheck: { version: 4, links: [f.blocked, second, publicLink] },
        submittedVersionNo: 4,
      },
    });
    await expectApiError(
      await f.repair(undefined, f.leaderAuth, publicLink.linkId),
      409,
      "CONFLICT",
    );
    const firstRepair = await f.repair();
    expect(firstRepair.status).toBe(200);
    expect(await firstRepair.json()).toMatchObject({
      status: "LINK_FIX_REQUIRED",
      linkFixDeadline: f.deadline.toISOString(),
      submittedVersion: 5,
    });
    await expectApiError(await f.repair(), 409, "CONFLICT");
    // The second URL can become public in place after the team changes the provider permissions.
    const last = await f.repair({ url: second.url }, f.leaderAuth, second.linkId);
    expect(last.status).toBe(200);
    expect(await last.json()).toMatchObject({ status: "SUBMITTED", submittedVersion: 6 });
    expect(
      await db.prisma.submissionVersion.findUniqueOrThrow({
        where: { submissionId_versionNo: { submissionId: f.submissionId, versionNo: 6 } },
      }),
    ).toMatchObject({
      content: {
        linksSnapshot: [
          { linkId: f.storedLink.id, url: REPLACEMENT_URL },
          { linkId: second.linkId, url: second.url },
          { linkId: publicLink.linkId, url: publicLink.url },
        ],
      },
    });
  });

  it("đọc lại giờ máy chủ sau khi kiểm tra URL và từ chối khi vừa hết hạn", async () => {
    const started = testSignal();
    const complete = testSignal();
    const fixture = await setupRepair(async (url) => {
      started.resolve();
      await complete.promise;
      return linkResult(url);
    });
    await fixture.openWindow();
    const response = fixture.repair();
    await started.promise;
    fixture.setNow(new Date(fixture.deadline.getTime() + 1));
    complete.resolve();
    await expectApiError(await response, 409, "LINK_FIX_WINDOW_CLOSED");
    expect(await db.prisma.submissionVersion.count({ where: { source: "LINK_FIX" } })).toBe(0);
  });

  it("phát sự kiện T-060 theo phiên bản, có rollback và chống lặp", async () => {
    const fixture = await setupRepair();
    const enqueue = () =>
      db.prisma.$transaction((tx) => enqueueSubmissionLinkRecheck(tx, fixture.submissionId, 2));
    await expect(
      db.prisma.$transaction(async (tx) => {
        await enqueueSubmissionLinkRecheck(tx, fixture.submissionId, 2);
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect(await db.prisma.outboxEvent.count()).toBe(0);
    const results = await Promise.all([enqueue(), enqueue()]);
    expect(results[0]).toEqual(results[1]);
    expect(await db.prisma.outboxEvent.findFirstOrThrow()).toMatchObject({
      eventType: "SUBMISSION_LINK_RECHECK",
      payload: { submissionId: fixture.submissionId, submittedVersion: 2 },
    });
  });
});

beforeEach(async () => {
  await db.reset();
  await cleanupRedisLocks();
});

afterAll(async () => {
  await cleanupRedisLocks();
  await redis?.quit();
  await db?.drop();
});

function buildRoutes(
  options: {
    prisma?: SubmissionDeps["prisma"];
    now?: () => Date;
    ttlMs?: number;
    fieldLockStore?: SubmissionDeps["fieldLockStore"];
    onFieldLockChanged?: SubmissionDeps["onFieldLockChanged"];
    onDraftUpdated?: SubmissionDeps["onDraftUpdated"];
  } = {},
) {
  const prismaFn = options.prisma ?? (() => db.prisma);
  const nowFn = options.now ?? (() => NOW);
  const lockStore = createRedisSubmissionFieldLockStore(redis, { ttlMs: options.ttlMs });
  const deps: SubmissionDeps = {
    prisma: prismaFn,
    now: nowFn,
    fieldLockStore: options.fieldLockStore ?? (() => lockStore),
    ...(options.onFieldLockChanged === undefined
      ? {}
      : { onFieldLockChanged: options.onFieldLockChanged }),
    ...(options.onDraftUpdated === undefined ? {} : { onDraftUpdated: options.onDraftUpdated }),
  };

  return {
    getSub: apiRoute(openRoundSubmissionEndpoint, createOpenRoundSubmissionHandler(deps)),
    initSub: apiRoute(initRoundSubmissionEndpoint, createInitRoundSubmissionHandler(deps)),
    saveDraft: apiRoute(saveSubmissionDraftEndpoint, createSaveSubmissionDraftHandler(deps)),
    lockField: apiRoute(
      acquireSubmissionFieldLockEndpoint,
      createAcquireSubmissionFieldLockHandler(deps),
    ),
    unlockField: apiRoute(
      releaseSubmissionFieldLockEndpoint,
      createReleaseSubmissionFieldLockHandler(deps),
    ),
    listVersions: apiRoute(
      listSubmissionVersionsEndpoint,
      createListSubmissionVersionsHandler(deps),
    ),
    restoreVersion: apiRoute(
      restoreSubmissionVersionEndpoint,
      createRestoreSubmissionVersionHandler(deps),
    ),
  };
}

async function loginAs(user: { id: string; systemRole: string }, now: Date = NOW) {
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t055",
    now,
  });
  const csrf = deriveCsrfToken(session.token);
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    csrf,
    headers: {
      cookie: `${SESSION_COOKIE}=${session.token}`,
      [CSRF_HEADER]: csrf,
      "content-type": "application/json",
    },
  };
}

let seq = 0;

async function setupTeamFixture(
  overrides: {
    competitionStatus?: string;
    roundStatus?: string;
    roundSeq?: number;
    submissionDeadline?: Date;
    teamStatus?: string;
  } = {},
) {
  seq += 1;
  const uniA = await factories.university();
  const uniB = await factories.university();
  const organizer = await factories.user({
    systemRole: "STAFF",
    universityId: uniA.id,
    verificationStatus: "DOMAIN_VERIFIED",
    verifiedAt: NOW,
  });
  const leader = await factories.user({
    systemRole: "STUDENT",
    fullName: `Trưởng Nhóm ${seq}`,
    universityId: uniA.id,
    verificationStatus: "DOMAIN_VERIFIED",
    verifiedAt: NOW,
  });
  const member = await factories.user({
    systemRole: "STUDENT",
    fullName: `Thành Viên ${seq}`,
    universityId: uniB.id,
    verificationStatus: "DOMAIN_VERIFIED",
    verifiedAt: NOW,
  });
  const outsider = await factories.user({
    systemRole: "STUDENT",
    fullName: `Người Ngoài ${seq}`,
    universityId: uniB.id,
    verificationStatus: "DOMAIN_VERIFIED",
    verifiedAt: NOW,
  });

  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId: uniA.id,
      name: `Đơn vị T055 ${seq}`,
      unitType: "CLUB",
      contactUserId: organizer.id,
      status: "APPROVED",
      contactName: "BTC",
      contactEmail: `btc-t055-${seq}@udn.vn`,
    },
  });
  const competition = await db.prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: `comp-t055-${seq}-${randomUUID().slice(0, 8)}`,
      title: `Cuộc thi T055 #${seq}`,
      template: "HACKATHON_48H",
      status: overrides.competitionStatus ?? "PUBLISHED",
      registrationDeadline: new Date("2027-01-08T00:00:00.000Z"),
      minTeamSize: 2,
      maxTeamSize: 4,
      minUniversities: 2,
      createdById: organizer.id,
    },
  });
  const round = await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: overrides.roundSeq ?? 1,
      name: `Vòng ${overrides.roundSeq ?? 1}`,
      status: overrides.roundStatus ?? "OPEN",
      opensAt: new Date("2027-01-01T00:00:00.000Z"),
      submissionDeadline: overrides.submissionDeadline ?? DEADLINE,
    },
  });
  const team = await db.prisma.team.create({
    data: {
      competitionId: competition.id,
      name: `Đội T055 ${seq}`,
      status: overrides.teamStatus ?? "RECRUITING",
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
    ],
  });

  return { organizer, unit, competition, round, team, leader, member, outsider };
}

describe("T-055: Soạn hồ sơ đa vòng, tự lưu, khóa trường, lịch sử & khôi phục (U07, QT7)", () => {
  it("API-28 GET thuần đọc + API-167 POST khởi tạo DRAFT idempotent đồng thời, chống IDOR, B02/QT10 và serialize files", async () => {
    const routes = buildRoutes();
    const { organizer, competition, round, team, leader, member, outsider } =
      await setupTeamFixture({
        teamStatus: "RECRUITING",
      });
    const leaderAuth = await loginAs(leader);
    const memberAuth = await loginAs(member);
    const outsiderAuth = await loginAs(outsider);

    // 1. Vòng chưa khởi tạo: API-28 GET trả 404 và KHÔNG tự ghi vào CSDL.
    const beforeInitGet = await routes.getSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
        headers: { cookie: leaderAuth.cookie },
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
    );
    expect(beforeInitGet.status).toBe(404);
    expect(await db.prisma.submission.count({ where: { teamId: team.id } })).toBe(0);

    // 2. Chống IDOR: người ngoài đội & cặp (team, round) khác cuộc thi nhận 404 NOT_FOUND.
    const otherComp = await setupTeamFixture();
    const outsiderPost = await routes.initSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
        method: "POST",
        headers: outsiderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
    );
    expect(outsiderPost.status).toBe(404);

    const crossCompPost = await routes.initSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${otherComp.round.id}/submission`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: otherComp.round.id }) },
    );
    expect(crossCompPost.status).toBe(404);

    // 3. Hai thành viên gọi API-167 đồng thời trên đội RECRUITING (QT3 cho phép soạn nháp):
    // 1 nhận 201, 1 nhận 200, cùng nhận 1 submissionId UUIDv7.
    const [initResA, initResB] = await Promise.all([
      routes.initSub(
        new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
          method: "POST",
          headers: leaderAuth.headers,
        }),
        { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
      ),
      routes.initSub(
        new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
          method: "POST",
          headers: memberAuth.headers,
        }),
        { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
      ),
    ]);
    expect([initResA.status, initResB.status].sort((a, b) => a - b)).toEqual([200, 201]);
    const bodyA = (await initResA.json()) as {
      submissionId: string;
      status: string;
      currentVersion: number;
      fields: Record<string, string>;
      links: unknown[];
      files: unknown[];
      deadlineAt: string;
      fieldLocks: unknown[];
    };
    const bodyB = (await initResB.json()) as typeof bodyA;
    trackedSubmissionIds.add(bodyA.submissionId);
    expect(bodyA.submissionId).toMatch(UUID_V7);
    expect(bodyB.submissionId).toBe(bodyA.submissionId);
    expect(bodyA.status).toBe("DRAFT");
    expect(bodyA.currentVersion).toBe(0);
    expect(bodyA.fields).toEqual({});
    expect(bodyA.links).toEqual([]);
    expect(bodyA.deadlineAt).toBe(DEADLINE.toISOString());

    // 4. Đính kèm SubmissionFile trực tiếp (mô phỏng T-083): API-28 GET trả files với sizeBytes kiểu number.
    await db.prisma.submissionFile.create({
      data: {
        submissionId: bodyA.submissionId,
        storageKey: `submissions/${bodyA.submissionId}/slides.pdf`,
        originalName: "slides.pdf",
        mimeType: "application/pdf",
        sizeBytes: 2048n,
        sha256: "b".repeat(64),
        scanStatus: "CLEAN",
        uploadedById: leader.id,
      },
    });
    const afterGet = await routes.getSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
        headers: { cookie: memberAuth.cookie },
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
    );
    expect(afterGet.status).toBe(200);
    const getBody = (await afterGet.json()) as typeof bodyA;
    expect(getBody.files).toHaveLength(1);
    expect(getBody.files[0]).toMatchObject({
      originalName: "slides.pdf",
      sizeBytes: 2048,
      scanStatus: "CLEAN",
    });

    // 5. B02 + QT10: vòng sau chỉ mở cho đội ADVANCED đã PUBLISHED ở vòng liền trước;
    // STAGED không được tiết lộ qua lỗi khác nhau và không cấp quyền tạo hồ sơ.
    const round2 = await db.prisma.round.create({
      data: {
        competitionId: competition.id,
        seq: 2,
        name: "Vòng 2",
        status: "OPEN",
        opensAt: new Date("2027-01-01T00:00:00.000Z"),
        submissionDeadline: DEADLINE,
      },
    });
    await db.prisma.competitionResult.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        teamId: team.id,
        status: "STAGED",
        outcome: "ELIMINATED",
      },
    });
    const stagedRound2Res = await routes.initSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round2.id}/submission`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: round2.id }) },
    );
    expect(stagedRound2Res.status).toBe(409);
    const stagedRound2Body: unknown = await stagedRound2Res.json();
    expect(JSON.stringify(stagedRound2Body)).not.toContain("STAGED");
    expect(stagedRound2Body).toMatchObject({ errorCode: "CONFLICT" });

    await db.prisma.competitionResult.update({
      where: { roundId_teamId: { roundId: round.id, teamId: team.id } },
      data: { status: "PUBLISHED", outcome: "ADVANCED", publishedAt: NOW },
    });
    const advancedRound2Res = await routes.initSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round2.id}/submission`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: round2.id }) },
    );
    expect(advancedRound2Res.status).toBe(201);
    const advancedRound2Body = (await advancedRound2Res.json()) as { submissionId: string };
    trackedSubmissionIds.add(advancedRound2Body.submissionId);

    await db.prisma.competitionResult.create({
      data: {
        competitionId: competition.id,
        roundId: round2.id,
        teamId: team.id,
        status: "PUBLISHED",
        outcome: "ELIMINATED",
        publishedAt: NOW,
      },
    });
    // Kết quả vòng 1 không đủ để vượt qua vòng 2; chỉ kết quả vòng liền trước được xét.
    const round3 = await db.prisma.round.create({
      data: {
        competitionId: competition.id,
        seq: 3,
        name: "Vòng 3",
        status: "OPEN",
        opensAt: new Date("2027-01-01T00:00:00.000Z"),
        submissionDeadline: DEADLINE,
      },
    });
    const eliminatedRes = await routes.initSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round3.id}/submission`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: round3.id }) },
    );
    expect(eliminatedRes.status).toBe(409);
    expect(((await eliminatedRes.json()) as { errorCode: string }).errorCode).toBe("CONFLICT");

    // 6. Vòng UPCOMING -> 409 ROUND_NOT_OPEN; quá hạn -> 409 DEADLINE_PASSED; đội WITHDRAWN -> 409 CONFLICT.
    const upcomingCtx = await setupTeamFixture({ roundStatus: "UPCOMING" });
    const upAuth = await loginAs(upcomingCtx.leader);
    const upRes = await routes.initSub(
      new Request(
        `${WEB_ORIGIN}/api/v1/teams/${upcomingCtx.team.id}/rounds/${upcomingCtx.round.id}/submission`,
        { method: "POST", headers: upAuth.headers },
      ),
      { params: Promise.resolve({ teamId: upcomingCtx.team.id, roundId: upcomingCtx.round.id }) },
    );
    expect(upRes.status).toBe(409);
    expect(((await upRes.json()) as { errorCode: string }).errorCode).toBe("ROUND_NOT_OPEN");

    const pastDeadlineCtx = await setupTeamFixture({
      submissionDeadline: new Date(NOW.getTime() - 1000),
    });
    const pastAuth = await loginAs(pastDeadlineCtx.leader);
    const pastRes = await routes.initSub(
      new Request(
        `${WEB_ORIGIN}/api/v1/teams/${pastDeadlineCtx.team.id}/rounds/${pastDeadlineCtx.round.id}/submission`,
        { method: "POST", headers: pastAuth.headers },
      ),
      {
        params: Promise.resolve({
          teamId: pastDeadlineCtx.team.id,
          roundId: pastDeadlineCtx.round.id,
        }),
      },
    );
    expect(pastRes.status).toBe(409);
    expect(((await pastRes.json()) as { errorCode: string }).errorCode).toBe("DEADLINE_PASSED");
    expect(organizer.id).toBeTruthy();
  });

  it("API-29: tự lưu, đồng bộ liên kết (giữ checkStatus link không đổi), bảo toàn LOCAL_RECOVERY khi xung đột, giữ D14 SUBMITTED, tranh chấp đồng thời & rollback", async () => {
    const draftEvents: DraftUpdatedEvent[] = [];
    const routes = buildRoutes({
      onDraftUpdated: (event) => {
        draftEvents.push(event);
      },
    });
    const { round, team, leader, member } = await setupTeamFixture();
    const leaderAuth = await loginAs(leader);
    const memberAuth = await loginAs(member);

    const initRes = await routes.initSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
    );
    const { submissionId } = (await initRes.json()) as { submissionId: string };
    trackedSubmissionIds.add(submissionId);

    // 1. Lưu v1 (AUTOSAVE) kèm 2 links.
    const v1Res = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 0,
          fields: { problem: "Vấn đề v1", solution: "Giải pháp v1" },
          links: [
            { fieldKey: "deck", url: "https://docs.google.com/presentation/d/v1" },
            { fieldKey: "repo", url: "https://github.com/ud-nexus/demo" },
          ],
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(v1Res.status).toBe(200);
    expect(await v1Res.json()).toEqual({ version: 1 });
    expect(draftEvents[0]).toMatchObject({
      submissionId,
      version: 1,
      updatedByUserId: leader.id,
    });

    // Giả lập repo link đã qua kiểm tra PUBLIC_OK trước đó; khi lưu v2 giữ nguyên repo nhưng đổi deck ->
    // repo phải giữ nguyên PUBLIC_OK + checkedAt, còn deck phải về PENDING!
    await db.prisma.submissionLink.update({
      where: { submissionId_fieldKey: { submissionId, fieldKey: "repo" } },
      data: { checkStatus: "PUBLIC_OK", checkedAt: NOW },
    });

    const v2Res = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: memberAuth.headers,
        body: JSON.stringify({
          baseVersion: 1,
          source: "MANUAL",
          fields: { problem: "Vấn đề v2", solution: "Giải pháp v1" },
          links: [
            { fieldKey: "deck", url: "https://docs.google.com/presentation/d/v2" },
            { fieldKey: "repo", url: "https://github.com/ud-nexus/demo" },
          ],
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(v2Res.status).toBe(200);
    expect(await v2Res.json()).toEqual({ version: 2 });

    const linksAfterV2 = await db.prisma.submissionLink.findMany({
      where: { submissionId },
      orderBy: { fieldKey: "asc" },
    });
    expect(linksAfterV2.find((l) => l.fieldKey === "deck")).toMatchObject({
      url: "https://docs.google.com/presentation/d/v2",
      checkStatus: "PENDING",
      checkedAt: null,
    });
    expect(linksAfterV2.find((l) => l.fieldKey === "repo")).toMatchObject({
      checkStatus: "PUBLIC_OK",
      checkedAt: NOW,
    });

    // 2. Thành viên khác gửi baseVersion=1 (lỗi thời) -> 409 VERSION_CONFLICT;
    // bản gọi được lưu bền vững thành v3 LOCAL_RECOVERY, trong khi currentVersionNo vẫn là 2 và links không bị ghi đè!
    const conflictRes = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 1,
          fields: { problem: "Bản xung đột cục bộ của Leader" },
          links: [{ fieldKey: "deck", url: "https://docs.google.com/presentation/d/stale" }],
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(conflictRes.status).toBe(409);
    const conflictBody = (await conflictRes.json()) as {
      errorCode: string;
      details: { currentVersion: number; recoveryVersion: number };
    };
    expect(conflictBody.errorCode).toBe("VERSION_CONFLICT");
    expect(conflictBody.details).toEqual({ currentVersion: 2, recoveryVersion: 3 });

    const afterConflictSub = await db.prisma.submission.findUniqueOrThrow({
      where: { id: submissionId },
    });
    expect(afterConflictSub.currentVersionNo).toBe(2);
    const recoveryVersionRow = await db.prisma.submissionVersion.findUniqueOrThrow({
      where: { submissionId_versionNo: { submissionId, versionNo: 3 } },
    });
    expect(recoveryVersionRow.source).toBe("LOCAL_RECOVERY");
    expect(recoveryVersionRow.createdById).toBe(leader.id);
    expect(recoveryVersionRow.content).toMatchObject({
      fields: { problem: "Bản xung đột cục bộ của Leader" },
    });

    // Deck link ở CSDL vẫn là v2 chứ không bị bản stale ghi đè.
    const deckAfterConflict = await db.prisma.submissionLink.findUniqueOrThrow({
      where: { submissionId_fieldKey: { submissionId, fieldKey: "deck" } },
    });
    expect(deckAfterConflict.url).toBe("https://docs.google.com/presentation/d/v2");

    // 3. Người đang giữ phiên bản mới nhất (baseVersion=2) lưu tiếp bình thường thành v4 (không đụng v3).
    const v4Res = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: memberAuth.headers,
        body: JSON.stringify({
          baseVersion: 2,
          fields: { problem: "Vấn đề v4", solution: "Giải pháp v1" },
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(v4Res.status).toBe(200);
    expect(await v4Res.json()).toEqual({ version: 4 });

    // 4. D14: khi hồ sơ đã SUBMITTED ở v4, lưu nháp mới trước hạn -> tạo v5, giữ nguyên status SUBMITTED & submittedVersionNo=4.
    await db.prisma.submission.update({
      where: { id: submissionId },
      data: {
        status: "SUBMITTED",
        submittedVersionNo: 4,
        submittedAt: NOW,
        submittedById: leader.id,
      },
    });
    const v5Res = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: memberAuth.headers,
        body: JSON.stringify({
          baseVersion: 4,
          fields: { problem: "Nháp sau khi đã nộp", solution: "Giải pháp v1" },
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(v5Res.status).toBe(200);
    expect(await v5Res.json()).toEqual({ version: 5 });
    const subAfterV5 = await db.prisma.submission.findUniqueOrThrow({
      where: { id: submissionId },
    });
    expect(subAfterV5.status).toBe("SUBMITTED");
    expect(subAfterV5.submittedVersionNo).toBe(4);
    expect(subAfterV5.currentVersionNo).toBe(5);

    // 5. Hai request PATCH đồng thời cùng baseVersion=5: 1 thắng (v6), 1 nhận 409 VERSION_CONFLICT (v7 LOCAL_RECOVERY).
    const [race1, race2] = await Promise.all([
      routes.saveDraft(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
          method: "PATCH",
          headers: leaderAuth.headers,
          body: JSON.stringify({
            baseVersion: 5,
            fields: { problem: "Đua từ Leader" },
          }),
        }),
        { params: Promise.resolve({ submissionId }) },
      ),
      routes.saveDraft(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
          method: "PATCH",
          headers: memberAuth.headers,
          body: JSON.stringify({
            baseVersion: 5,
            fields: { problem: "Đua từ Member" },
          }),
        }),
        { params: Promise.resolve({ submissionId }) },
      ),
    ]);
    expect([race1.status, race2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const winnerRes = race1.status === 200 ? race1 : race2;
    const loserRes = race1.status === 409 ? race1 : race2;
    expect(await winnerRes.json()).toEqual({ version: 6 });
    expect(await loserRes.json()).toMatchObject({
      errorCode: "VERSION_CONFLICT",
      details: { currentVersion: 6, recoveryVersion: 7 },
    });

    // 6. Transaction rollback khi submission.update lỗi: không để lại submissionVersion mồ côi hay sửa links.
    const failingPrisma = db.prisma.$extends({
      query: {
        submission: {
          update() {
            return Promise.reject(new Error("Simulated submission.update error"));
          },
        },
      },
    }) as unknown as typeof db.prisma;
    const rbRoutes = buildRoutes({ prisma: () => failingPrisma });
    const rbRes = await rbRoutes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 6,
          fields: { problem: "Sẽ rollback" },
          links: [{ fieldKey: "demo", url: "https://youtu.be/rollback" }],
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(rbRes.status).toBe(500);
    expect(await db.prisma.submissionVersion.count({ where: { submissionId, versionNo: 8 } })).toBe(
      0,
    );
    expect(
      await db.prisma.submissionLink.count({ where: { submissionId, fieldKey: "demo" } }),
    ).toBe(0);
  });

  it("API-30 & API-31: khóa trường Redis 60s, gia hạn, 423 FIELD_LOCKED (cả ở API-29 & đồng thời), nhả khóa và tự hết hạn TTL", async () => {
    const lockEvents: FieldLockChangedEvent[] = [];
    const routes = buildRoutes({
      onFieldLockChanged: (event) => {
        lockEvents.push(event);
      },
    });
    const { round, team, leader, member, outsider } = await setupTeamFixture();
    const leaderAuth = await loginAs(leader);
    const memberAuth = await loginAs(member);
    const outsiderAuth = await loginAs(outsider);

    const initRes = await routes.initSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
    );
    const { submissionId } = (await initRes.json()) as { submissionId: string };
    trackedSubmissionIds.add(submissionId);

    // Tạo bản nháp v1 có sẵn problem & solution.
    await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 0,
          fields: { problem: "Ban đầu", solution: "Ban đầu" },
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );

    // 1. Chống IDOR: outsider gọi POST/DELETE khóa trường -> 404.
    const outsiderLock = await routes.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: outsiderAuth.headers,
        body: JSON.stringify({ fieldKey: "problem" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(outsiderLock.status).toBe(404);

    // 2. Leader giữ khóa trường "problem" -> 200 kèm TTL 60 giây, Redis PTTL > 50s, API-28 liệt kê fieldLocks.
    const acquireRes = await routes.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ fieldKey: "problem" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(acquireRes.status).toBe(200);
    expect(await acquireRes.json()).toEqual({
      fieldKey: "problem",
      expiresAt: new Date(NOW.getTime() + 60_000).toISOString(),
    });
    expect(await redis.pttl(submissionFieldLockKey(submissionId, "problem"))).toBeGreaterThan(
      50_000,
    );
    expect(lockEvents.at(-1)).toMatchObject({
      submissionId,
      fieldKey: "problem",
      lockedBy: leader.fullName,
      lockedByUserId: leader.id,
    });

    // Gia hạn idempotent (heartbeat) thành công cho chính người đang giữ khóa.
    const renewRes = await routes.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ fieldKey: "problem" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(renewRes.status).toBe(200);

    // 3. Thành viên thứ hai xin khóa cùng trường -> 423 FIELD_LOCKED kèm lockedBy và expiresAt.
    const blockedLock = await routes.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: memberAuth.headers,
        body: JSON.stringify({ fieldKey: "problem" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(blockedLock.status).toBe(423);
    expect(await blockedLock.json()).toMatchObject({
      errorCode: "FIELD_LOCKED",
      details: {
        fieldKey: "problem",
        lockedBy: leader.fullName,
        lockedByUserId: leader.id,
      },
    });

    // 4. API-28 trả fieldLocks gồm khóa đang hiệu lực.
    const openView = await routes.getSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
        headers: { cookie: memberAuth.cookie },
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
    );
    expect(openView.status).toBe(200);
    const viewBody = (await openView.json()) as {
      fieldLocks: { fieldKey: string; lockedBy: string; lockedByUserId: string }[];
    };
    expect(viewBody.fieldLocks).toHaveLength(1);
    expect(viewBody.fieldLocks[0]).toMatchObject({
      fieldKey: "problem",
      lockedBy: leader.fullName,
      lockedByUserId: leader.id,
    });

    // 5. Member cố autosave sửa trường "problem" bị Leader khóa -> 423 FIELD_LOCKED;
    // nhưng Member autosave trường khác ("solution") khi giữ nguyên "problem" -> 200 thành công!
    const blockedSave = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: memberAuth.headers,
        body: JSON.stringify({
          baseVersion: 1,
          fields: { problem: "Ghi đè trái phép", solution: "Ban đầu" },
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(blockedSave.status).toBe(423);
    expect(((await blockedSave.json()) as { errorCode: string }).errorCode).toBe("FIELD_LOCKED");

    const unlockedSave = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: memberAuth.headers,
        body: JSON.stringify({
          baseVersion: 1,
          fields: { problem: "Ban đầu", solution: "Sửa ô không bị khóa" },
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(unlockedSave.status).toBe(200);
    expect(await unlockedSave.json()).toEqual({ version: 2 });

    // 6. Member không thể nhả khóa của Leader (403 FORBIDDEN, khóa giữ nguyên);
    // hai người đua xin khóa trường mới "budget" -> 1 nhận 200, 1 nhận 423.
    const illegalUnlock = await routes.unlockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks/problem`, {
        method: "DELETE",
        headers: { cookie: memberAuth.cookie, [CSRF_HEADER]: memberAuth.csrf },
      }),
      { params: Promise.resolve({ submissionId, fieldKey: "problem" }) },
    );
    expect(illegalUnlock.status).toBe(403);

    const [raceLockA, raceLockB] = await Promise.all([
      routes.lockField(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
          method: "POST",
          headers: leaderAuth.headers,
          body: JSON.stringify({ fieldKey: "budget" }),
        }),
        { params: Promise.resolve({ submissionId }) },
      ),
      routes.lockField(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
          method: "POST",
          headers: memberAuth.headers,
          body: JSON.stringify({ fieldKey: "budget" }),
        }),
        { params: Promise.resolve({ submissionId }) },
      ),
    ]);
    expect([raceLockA.status, raceLockB.status].sort((a, b) => a - b)).toEqual([200, 423]);

    // 7. Leader nhả khóa "problem" -> 204 (gọi lại -> 404), sự kiện phát lockedBy: null, sau đó Member khóa được.
    const unlockOk = await routes.unlockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks/problem`, {
        method: "DELETE",
        headers: { cookie: leaderAuth.cookie, [CSRF_HEADER]: leaderAuth.csrf },
      }),
      { params: Promise.resolve({ submissionId, fieldKey: "problem" }) },
    );
    expect(unlockOk.status).toBe(204);
    expect(lockEvents.at(-1)).toMatchObject({
      submissionId,
      fieldKey: "problem",
      lockedBy: null,
      expiresAt: null,
    });

    const unlockAgain = await routes.unlockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks/problem`, {
        method: "DELETE",
        headers: { cookie: leaderAuth.cookie, [CSRF_HEADER]: leaderAuth.csrf },
      }),
      { params: Promise.resolve({ submissionId, fieldKey: "problem" }) },
    );
    expect(unlockAgain.status).toBe(404);

    // 8. Tự hết hạn Redis TTL thật (dùng TTL 150ms cho ca kiểm chứng TTL hết hạn).
    const shortRoutes = buildRoutes({ ttlMs: 150 });
    const shortLock = await shortRoutes.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ fieldKey: "summary" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(shortLock.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 220));

    const takeExpiredLock = await shortRoutes.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: memberAuth.headers,
        body: JSON.stringify({ fieldKey: "summary" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(takeExpiredLock.status).toBe(200);

    // 9. Sau khi khóa TTL ngắn của Leader tự hết hạn, Member chiếm khóa bằng TTL chuẩn -> Leader lưu bị chặn 423 FIELD_LOCKED.
    const takeoverRoutes = buildRoutes({ ttlMs: 120 });
    await takeoverRoutes.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ fieldKey: "deck" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    // Đợi quá TTL 120ms để khóa `deck` của Leader tự hết hạn rồi Member chiếm lại khóa qua API-30 (TTL chuẩn 60s).
    await new Promise((resolve) => setTimeout(resolve, 180));
    const memberTakeover = await routes.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: memberAuth.headers,
        body: JSON.stringify({ fieldKey: "deck" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(memberTakeover.status).toBe(200);

    const leaderBlockedRes = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 2,
          fields: { problem: "Ban đầu", solution: "Sửa ô không bị khóa", deck: "Ghi muộn" },
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(leaderBlockedRes.status).toBe(423);
    expect(await leaderBlockedRes.json()).toMatchObject({
      errorCode: "FIELD_LOCKED",
      details: { fieldKey: "deck", lockedByUserId: member.id },
    });
  });

  it("API-32 & API-33: phân trang lịch sử, khôi phục LOCAL_RECOVERY/OFFICIAL, giữ bất biến D14, khóa trường và chặn quá hạn/trạng thái", async () => {
    const routes = buildRoutes();
    const { round, team, leader, member, outsider } = await setupTeamFixture();
    const leaderAuth = await loginAs(leader);
    const memberAuth = await loginAs(member);
    const outsiderAuth = await loginAs(outsider);

    const initRes = await routes.initSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
    );
    const { submissionId } = (await initRes.json()) as { submissionId: string };
    trackedSubmissionIds.add(submissionId);

    // Tạo v1, v2, v3 (LOCAL_RECOVERY) và chèn v4 OFFICIAL để test khôi phục + bất biến D14.
    await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 0,
          fields: { problem: "V1", summary: "Tóm tắt v1" },
          links: [{ fieldKey: "deck", url: "https://docs.google.com/presentation/d/1" }],
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: memberAuth.headers,
        body: JSON.stringify({
          baseVersion: 1,
          fields: { problem: "V2", summary: "Tóm tắt v2" },
          links: [{ fieldKey: "deck", url: "https://docs.google.com/presentation/d/2" }],
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    // Tạo v3 LOCAL_RECOVERY từ xung đột ở baseVersion=1.
    const conflictV3 = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 1,
          fields: { problem: "Bản LOCAL_RECOVERY cần giữ", summary: "Khôi phục được" },
          links: [{ fieldKey: "deck", url: "https://docs.google.com/presentation/d/recovery" }],
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(conflictV3.status).toBe(409);

    // Tạo v4 OFFICIAL (giả lập nộp chính thức trước đó của T-058).
    await db.prisma.submissionVersion.create({
      data: {
        submissionId,
        versionNo: 4,
        source: "OFFICIAL",
        createdById: leader.id,
        content: {
          fields: { problem: "Chính thức v4" },
          linksSnapshot: [{ fieldKey: "deck", url: "https://docs.google.com/presentation/d/4" }],
          filesSnapshot: [],
        },
      },
    });
    await db.prisma.submission.update({
      where: { id: submissionId },
      data: {
        status: "SUBMITTED",
        currentVersionNo: 4,
        submittedVersionNo: 4,
        submittedAt: NOW,
        submittedById: leader.id,
      },
    });

    // 1. API-32: chưa đăng nhập -> 401, người ngoài đội -> 404; thành viên -> phân trang mới nhất trước (v4, v3, v2, v1).
    const unauthHist = await routes.listVersions(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions`),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(unauthHist.status).toBe(401);
    const outsiderRealHist = await routes.listVersions(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions`, {
        headers: { cookie: outsiderAuth.cookie },
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(outsiderRealHist.status).toBe(404);

    const histPage1 = await routes.listVersions(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions?page=1&size=2`, {
        headers: { cookie: memberAuth.cookie },
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(histPage1.status).toBe(200);
    const page1Body = (await histPage1.json()) as {
      data: { version: number; source: string; createdBy: { id: string; fullName: string } }[];
      meta: { page: number; size: number; total: number; totalPages: number };
    };
    expect(page1Body.meta).toEqual({ page: 1, size: 2, total: 4, totalPages: 2 });
    expect(page1Body.data.map((item) => [item.version, item.source])).toEqual([
      [4, "OFFICIAL"],
      [3, "LOCAL_RECOVERY"],
    ]);

    // 2. Khi Leader đang giữ khóa "problem", Member khôi phục v3 (làm đổi problem) -> 423 FIELD_LOCKED!
    await routes.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ fieldKey: "problem" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    const lockedRestore = await routes.restoreVersion(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions/3/restore`, {
        method: "POST",
        headers: memberAuth.headers,
      }),
      { params: Promise.resolve({ submissionId, version: "3" }) },
    );
    expect(lockedRestore.status).toBe(423);

    // Sau khi Leader nhả khóa, Member khôi phục v3 thành công -> tạo v5 MANUAL, giữ nguyên v3 & v4 OFFICIAL + submittedVersionNo=4!
    await routes.unlockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks/problem`, {
        method: "DELETE",
        headers: { cookie: leaderAuth.cookie, [CSRF_HEADER]: leaderAuth.csrf },
      }),
      { params: Promise.resolve({ submissionId, fieldKey: "problem" }) },
    );

    const restoreOk = await routes.restoreVersion(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions/3/restore`, {
        method: "POST",
        headers: memberAuth.headers,
      }),
      { params: Promise.resolve({ submissionId, version: "3" }) },
    );
    expect(restoreOk.status).toBe(200);
    const restoreBody = (await restoreOk.json()) as {
      version: number;
      restoredFromVersion: number;
      status: string;
      fields: Record<string, string>;
      links: { fieldKey: string; url: string }[];
    };
    expect(restoreBody).toMatchObject({
      version: 5,
      restoredFromVersion: 3,
      status: "SUBMITTED",
      fields: {
        problem: "Bản LOCAL_RECOVERY cần giữ",
        summary: "Khôi phục được",
      },
    });
    expect(restoreBody.links).toHaveLength(1);
    expect(restoreBody.links[0]?.url).toBe("https://docs.google.com/presentation/d/recovery");

    const subAfterRestore = await db.prisma.submission.findUniqueOrThrow({
      where: { id: submissionId },
    });
    expect(subAfterRestore.currentVersionNo).toBe(5);
    expect(subAfterRestore.submittedVersionNo).toBe(4);
    const v4StillOfficial = await db.prisma.submissionVersion.findUniqueOrThrow({
      where: { submissionId_versionNo: { submissionId, versionNo: 4 } },
    });
    expect(v4StillOfficial.source).toBe("OFFICIAL");

    // 2b. Gắn 1 tệp CLEAN vào submission, rồi khôi phục chính bản OFFICIAL v4 -> tạo v6 MANUAL,
    // giữ nguyên v4 OFFICIAL (linksSnapshot/filesSnapshot), giữ nguyên SubmissionFile và không tồn tại version 999 (404).
    const attachedFile = await db.prisma.submissionFile.create({
      data: {
        submissionId,
        uploadedById: leader.id,
        storageKey: `submissions/${submissionId}/preserve-file.pdf`,
        originalName: "preserve-file.pdf",
        mimeType: "application/pdf",
        sizeBytes: BigInt(1024),
        sha256: "b".repeat(64),
        scanStatus: "CLEAN",
      },
    });
    const restoreOfficial = await routes.restoreVersion(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions/4/restore`, {
        method: "POST",
        headers: memberAuth.headers,
      }),
      { params: Promise.resolve({ submissionId, version: "4" }) },
    );
    expect(restoreOfficial.status).toBe(200);
    const restoreOfficialBody = (await restoreOfficial.json()) as {
      version: number;
      restoredFromVersion: number;
      status: string;
      fields: Record<string, string>;
      links: { fieldKey: string; url: string }[];
    };
    expect(restoreOfficialBody).toMatchObject({
      version: 6,
      restoredFromVersion: 4,
      status: "SUBMITTED",
      fields: { problem: "Chính thức v4" },
    });
    expect(restoreOfficialBody.links[0]?.url).toBe("https://docs.google.com/presentation/d/4");
    expect(
      await db.prisma.submissionFile.findUnique({ where: { id: attachedFile.id } }),
    ).not.toBeNull();
    const v4ContentAfter = await db.prisma.submissionVersion.findUniqueOrThrow({
      where: { submissionId_versionNo: { submissionId, versionNo: 4 } },
    });
    expect(v4ContentAfter.source).toBe("OFFICIAL");
    expect(v4ContentAfter.content).toMatchObject({
      fields: { problem: "Chính thức v4" },
      linksSnapshot: [{ fieldKey: "deck", url: "https://docs.google.com/presentation/d/4" }],
      filesSnapshot: [],
    });

    const missingVerRes = await routes.restoreVersion(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions/999/restore`, {
        method: "POST",
        headers: memberAuth.headers,
      }),
      { params: Promise.resolve({ submissionId, version: "999" }) },
    );
    expect(missingVerRes.status).toBe(404);

    // 3. Quá hạn nộp trong lúc đang chờ khóa dòng (tất định với lockSubmissionForUpdate) -> 409 DEADLINE_PASSED trên API-29 & API-33.
    let currentTime = new Date(DEADLINE.getTime() - 1000);
    const deadlineRoutes = buildRoutes({ now: () => currentTime });
    const freshAuth = await loginAs(member, currentTime);

    let markLockHeld!: () => void;
    const lockHeld = new Promise<void>((resolve) => {
      markLockHeld = resolve;
    });
    let releaseLock!: () => void;
    const holdUntil = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });

    const lockTx = db.prisma.$transaction(async (tx) => {
      await lockSubmissionForUpdate(tx, submissionId);
      markLockHeld();
      await holdUntil;
    });
    await lockHeld;

    const pendingRestore = deadlineRoutes.restoreVersion(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions/1/restore`, {
        method: "POST",
        headers: freshAuth.headers,
      }),
      { params: Promise.resolve({ submissionId, version: "1" }) },
    );
    await new Promise((resolve) => setTimeout(resolve, 150));
    currentTime = new Date(DEADLINE.getTime() + 1000);
    releaseLock();
    await lockTx;

    const expiredRestoreRes = await pendingRestore;
    expect(expiredRestoreRes.status).toBe(409);
    expect(((await expiredRestoreRes.json()) as { errorCode: string }).errorCode).toBe(
      "DEADLINE_PASSED",
    );

    // Sau hạn: API-28 & API-32 vẫn đọc được; API-29 & API-30 trả 409 DEADLINE_PASSED.
    const expiredSaveRes = await deadlineRoutes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: freshAuth.headers,
        body: JSON.stringify({ baseVersion: 6, fields: { problem: "Sau hạn" } }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(expiredSaveRes.status).toBe(409);
    expect(((await expiredSaveRes.json()) as { errorCode: string }).errorCode).toBe(
      "DEADLINE_PASSED",
    );
    expect(
      (
        await deadlineRoutes.listVersions(
          new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions`, {
            headers: { cookie: freshAuth.cookie },
          }),
          { params: Promise.resolve({ submissionId }) },
        )
      ).status,
    ).toBe(200);

    // 4. LINK_FIX_REQUIRED -> API-29 & API-33 trả 409 CONFLICT (giờ vẫn trước hạn khi dùng routes gốc).
    await db.prisma.submission.update({
      where: { id: submissionId },
      data: { status: "LINK_FIX_REQUIRED", linkFixDeadline: new Date(NOW.getTime() + 86_400_000) },
    });
    const linkFixSaveRes = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({ baseVersion: 6, fields: { problem: "Sửa khi LINK_FIX" } }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(linkFixSaveRes.status).toBe(409);
    expect(((await linkFixSaveRes.json()) as { errorCode: string }).errorCode).toBe("CONFLICT");
  });

  it("chỉ cho ghi ở vòng sau khi kết quả liền trước ADVANCED/PUBLISHED; chặn ghi sau khi bị loại, chuẩn hóa UUID khóa và chặn Redis lỗi", async () => {
    const routes = buildRoutes();
    const ctx = await setupTeamFixture({ competitionStatus: "PUBLISHED", roundStatus: "OPEN" });
    const leaderAuth = await loginAs(ctx.leader);
    const memberAuth = await loginAs(ctx.member);

    // Tạo vòng 2 sau kết quả ADVANCED đã công bố.
    const round2 = await db.prisma.round.create({
      data: {
        competitionId: ctx.competition.id,
        seq: 2,
        name: "Vòng 2 Review Fixes",
        status: "OPEN",
        opensAt: new Date("2027-01-01T00:00:00.000Z"),
        submissionDeadline: DEADLINE,
      },
    });
    await db.prisma.competitionResult.create({
      data: {
        competitionId: ctx.competition.id,
        roundId: ctx.round.id,
        teamId: ctx.team.id,
        status: "PUBLISHED",
        outcome: "ADVANCED",
        publishedAt: NOW,
      },
    });

    const advancedInitRes = await routes.initSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${ctx.team.id}/rounds/${round2.id}/submission`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: ctx.team.id, roundId: round2.id }) },
    );
    expect(advancedInitRes.status).toBe(201);
    const { submissionId } = (await advancedInitRes.json()) as { submissionId: string };
    trackedSubmissionIds.add(submissionId);

    // Tạo bản nháp hợp lệ sau khi vòng liền trước đã công bố ADVANCED.
    const v1SaveRes = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 0,
          fields: { problem: "Nháp vòng 2 sau ADVANCED" },
          links: [{ fieldKey: "repo", url: "https://github.com/org/advanced" }],
          source: "MANUAL",
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(v1SaveRes.status).toBe(200);

    // P2: Khóa bằng API-30, nhả khóa bằng API-31 với UUID viết hoa -> 204 và thành viên khác giữ lại được ngay.
    const lockEvents: FieldLockChangedEvent[] = [];
    const routesWithEvents = buildRoutes({
      onFieldLockChanged: (event) => {
        lockEvents.push(event);
      },
    });
    const acquireRes = await routesWithEvents.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ fieldKey: "problem" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(acquireRes.status).toBe(200);

    const upperSubId = submissionId.toUpperCase();
    const releaseUpperRes = await routesWithEvents.unlockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${upperSubId}/field-locks/problem`, {
        method: "DELETE",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ submissionId: upperSubId, fieldKey: "problem" }) },
    );
    expect(releaseUpperRes.status).toBe(204);
    expect(lockEvents.at(-1)?.submissionId).toBe(submissionId);

    const memberAcquireAfter = await routes.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: memberAuth.headers,
        body: JSON.stringify({ fieldKey: "problem" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(memberAcquireAfter.status).toBe(200);

    // P2: {"title":"A"," title ":"B"} và ký tự NUL "\u0000" bị từ chối 400 ở cả lưu thường và LOCAL_RECOVERY.
    for (const baseVersion of [1, 0]) {
      const wsRes = await routes.saveDraft(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
          method: "PATCH",
          headers: memberAuth.headers,
          body: JSON.stringify({ baseVersion, fields: { title: "A", " title ": "B" } }),
        }),
        { params: Promise.resolve({ submissionId }) },
      );
      expect(wsRes.status).toBe(400);

      const nulRes = await routes.saveDraft(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
          method: "PATCH",
          headers: memberAuth.headers,
          body: JSON.stringify({ baseVersion, fields: { title: "a\u0000b" } }),
        }),
        { params: Promise.resolve({ submissionId }) },
      );
      expect(nulRes.status).toBe(400);
    }

    // P1: Khi listActive trên Redis ném lỗi -> API-29 (bản hiện hành) & API-33 trả 503 và giữ nguyên phiên bản/liên kết;
    // riêng LOCAL_RECOVERY (baseVersion < currentVersionNo) vẫn bảo toàn bản khôi phục 409 VERSION_CONFLICT.
    const brokenLockStore: SubmissionFieldLockStore = {
      acquireOrRenew: () => Promise.reject(new Error("Redis unavailable")),
      release: () => Promise.reject(new Error("Redis unavailable")),
      listActive: () => Promise.reject(new Error("Redis unavailable")),
    };
    const degradedRoutes = buildRoutes({ fieldLockStore: () => brokenLockStore });

    const errSaveRes = await degradedRoutes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 1,
          fields: { problem: "Cố lưu đè khóa khi Redis chết" },
          links: [{ fieldKey: "repo", url: "https://github.com/org/hijack" }],
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(errSaveRes.status).toBe(503);
    expect(((await errSaveRes.json()) as { errorCode: string }).errorCode).toBe(
      "SERVICE_NOT_READY",
    );

    const errRestoreRes = await degradedRoutes.restoreVersion(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions/1/restore`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ submissionId, version: "1" }) },
    );
    expect(errRestoreRes.status).toBe(503);
    expect(((await errRestoreRes.json()) as { errorCode: string }).errorCode).toBe(
      "SERVICE_NOT_READY",
    );

    const recoveryWhileDegraded = await degradedRoutes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 0,
          fields: { problem: "Bản khôi phục khi Redis lỗi" },
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(recoveryWhileDegraded.status).toBe(409);
    expect(((await recoveryWhileDegraded.json()) as { errorCode: string }).errorCode).toBe(
      "VERSION_CONFLICT",
    );

    const subBeforeElim = await db.prisma.submission.findUniqueOrThrow({
      where: { id: submissionId },
      include: { links: { orderBy: { id: "asc" } }, versions: { orderBy: { versionNo: "asc" } } },
    });
    const lockStore = createRedisSubmissionFieldLockStore(redis);
    const locksBeforeElim = (await lockStore.listActive(submissionId, NOW)).map(
      ({ fieldKey, lockedByUserId }) => ({ fieldKey, lockedByUserId }),
    );
    expect(subBeforeElim.currentVersionNo).toBe(1);
    expect(subBeforeElim.links).toHaveLength(1);
    expect(subBeforeElim.links[0]?.url).toBe("https://github.com/org/advanced");

    // P1: Chuyển kết quả vòng 1 sang PUBLISHED / ELIMINATED -> API-29, API-30 và API-33 đều bị chặn 409 CONFLICT.
    await db.prisma.competitionResult.update({
      where: { roundId_teamId: { roundId: ctx.round.id, teamId: ctx.team.id } },
      data: { status: "PUBLISHED", outcome: "ELIMINATED", publishedAt: NOW },
    });

    const elimSaveRes = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 1,
          fields: { problem: "Ghi sau khi bị loại" },
          links: [{ fieldKey: "repo", url: "https://github.com/org/after-elim" }],
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(elimSaveRes.status).toBe(409);
    expect(((await elimSaveRes.json()) as { errorCode: string }).errorCode).toBe("CONFLICT");

    const elimLockRes = await routes.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ fieldKey: "summary" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(elimLockRes.status).toBe(409);
    expect(((await elimLockRes.json()) as { errorCode: string }).errorCode).toBe("CONFLICT");

    const elimRestoreRes = await routes.restoreVersion(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions/1/restore`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ submissionId, version: "1" }) },
    );
    expect(elimRestoreRes.status).toBe(409);
    expect(((await elimRestoreRes.json()) as { errorCode: string }).errorCode).toBe("CONFLICT");

    const subAfterElim = await db.prisma.submission.findUniqueOrThrow({
      where: { id: submissionId },
      include: { links: { orderBy: { id: "asc" } }, versions: { orderBy: { versionNo: "asc" } } },
    });
    expect(subAfterElim).toEqual(subBeforeElim);
    expect(
      (await lockStore.listActive(submissionId, NOW)).map(({ fieldKey, lockedByUserId }) => ({
        fieldKey,
        lockedByUserId,
      })),
    ).toEqual(locksBeforeElim);
  });

  it("tuần tự hóa tranh chấp cấp khóa (API-30) với lưu/khôi phục (API-29, API-33) và chặn U+0000 trong links[].url ở cả LOCAL_RECOVERY", async () => {
    const routes = buildRoutes();
    const ctx = await setupTeamFixture({ competitionStatus: "PUBLISHED", roundStatus: "OPEN" });
    const leaderAuth = await loginAs(ctx.leader);
    const memberAuth = await loginAs(ctx.member);

    const initRes = await routes.initSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${ctx.team.id}/rounds/${ctx.round.id}/submission`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: ctx.team.id, roundId: ctx.round.id }) },
    );
    expect(initRes.status).toBe(201);
    const { submissionId } = (await initRes.json()) as { submissionId: string };
    trackedSubmissionIds.add(submissionId);

    const v1Res = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 0,
          fields: { problem: "Vấn đề gốc v1", solution: "Giải pháp v1" },
          links: [{ fieldKey: "repo", url: "https://github.com/org/valid-v1" }],
          source: "MANUAL",
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(v1Res.status).toBe(200);

    // 1. P2: links[0].url chứa U+0000 bị từ chối 400 VALIDATION_ERROR ở cả lưu thường (baseVersion: 1)
    // lẫn LOCAL_RECOVERY (baseVersion: 0), không gây 500 SQLSTATE 22021 ở PostgreSQL.
    for (const baseVersion of [1, 0]) {
      const nulUrlRes = await routes.saveDraft(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
          method: "PATCH",
          headers: memberAuth.headers,
          body: JSON.stringify({
            baseVersion,
            fields: { problem: "Thử lưu URL NUL" },
            links: [{ fieldKey: "repo", url: "https://github.com/org/a\u0000b" }],
          }),
        }),
        { params: Promise.resolve({ submissionId }) },
      );
      expect(nulUrlRes.status).toBe(400);
      expect(((await nulUrlRes.json()) as { errorCode: string }).errorCode).toBe(
        "VALIDATION_ERROR",
      );
    }
    expect(await db.prisma.submissionVersion.count({ where: { submissionId } })).toBe(1);
    expect(await db.prisma.submissionLink.count({ where: { submissionId } })).toBe(1);

    // 2. P1 Thứ tự A: API-29 đọc danh sách khóa rồi tạm dừng trong khi API-30 của thành viên khác gọi đồng thời.
    // Do dùng chung lockSubmissionForUpdate, API-30 phải chờ API-29 commit xong mới cấp khóa trên Redis.
    const baseStore = createRedisSubmissionFieldLockStore(redis);
    const timeline: string[] = [];
    let markSaveListedLocks!: () => void;
    const saveListedLocks = new Promise<void>((resolve) => {
      markSaveListedLocks = resolve;
    });
    let pauseAfterListMs = 150;

    const orderAStore: SubmissionFieldLockStore = {
      async acquireOrRenew(input) {
        const res = await baseStore.acquireOrRenew(input);
        timeline.push("api30:acquired");
        return res;
      },
      release: (input) => baseStore.release(input),
      async listActive(subId, now) {
        const locks = await baseStore.listActive(subId, now);
        timeline.push("save:listActive");
        markSaveListedLocks();
        await new Promise((resolve) => setTimeout(resolve, pauseAfterListMs));
        return locks;
      },
    };
    const orderARoutes = buildRoutes({ fieldLockStore: () => orderAStore });

    const concurrentSave = orderARoutes
      .saveDraft(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
          method: "PATCH",
          headers: leaderAuth.headers,
          body: JSON.stringify({
            baseVersion: 1,
            fields: { problem: "Lưu trước khi khóa", solution: "Giải pháp v1" },
          }),
        }),
        { params: Promise.resolve({ submissionId }) },
      )
      .then((res) => {
        timeline.push(`api29:status=${res.status}`);
        return res;
      });

    await saveListedLocks;
    const concurrentLock = orderARoutes
      .lockField(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
          method: "POST",
          headers: memberAuth.headers,
          body: JSON.stringify({ fieldKey: "problem" }),
        }),
        { params: Promise.resolve({ submissionId }) },
      )
      .then((res) => {
        timeline.push(`api30:status=${res.status}`);
        return res;
      });

    const [saveResA, lockResA] = await Promise.all([concurrentSave, concurrentLock]);
    expect(saveResA.status).toBe(200);
    expect(lockResA.status).toBe(200);
    // Bảo đảm API-29 hoàn tất commit trước khi API-30 được cấp khóa trên Redis.
    expect(timeline.indexOf("api29:status=200")).toBeLessThan(timeline.indexOf("api30:acquired"));

    // 3. Trường hợp khóa đã có trước (member đang giữ khóa problem) -> API-29 bị chặn 423 FIELD_LOCKED.
    const blockedWhenLockedBefore = await routes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 2,
          fields: { problem: "Ghi đè khi đã có khóa trước", solution: "Giải pháp v1" },
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(blockedWhenLockedBefore.status).toBe(423);
    expect(((await blockedWhenLockedBefore.json()) as { errorCode: string }).errorCode).toBe(
      "FIELD_LOCKED",
    );

    // Nhả khóa problem để kiểm thử Thứ tự B (API-30 vào trước và tạm giữ giao dịch trong khi API-29 gọi đồng thời).
    const unlockRes1 = await routes.unlockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks/problem`, {
        method: "DELETE",
        headers: memberAuth.headers,
      }),
      { params: Promise.resolve({ submissionId, fieldKey: "problem" }) },
    );
    expect(unlockRes1.status).toBe(204);

    // 4. P1 Thứ tự B: API-30 cấp khóa problem trên Redis rồi giữ transaction trước khi commit;
    // API-29 chạy đồng thời phải chờ API-30 commit, đọc lại danh sách khóa và trả 423 FIELD_LOCKED.
    let markLockAcquired!: () => void;
    const lockAcquired = new Promise<void>((resolve) => {
      markLockAcquired = resolve;
    });
    const orderBStore: SubmissionFieldLockStore = {
      async acquireOrRenew(input) {
        const res = await baseStore.acquireOrRenew(input);
        markLockAcquired();
        await new Promise((resolve) => setTimeout(resolve, 150));
        return res;
      },
      release: (input) => baseStore.release(input),
      listActive: (subId, now) => baseStore.listActive(subId, now),
    };
    const orderBRoutes = buildRoutes({ fieldLockStore: () => orderBStore });

    const lockFirstPromise = orderBRoutes.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: memberAuth.headers,
        body: JSON.stringify({ fieldKey: "problem" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    await lockAcquired;

    const saveDuringLockPromise = orderBRoutes.saveDraft(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: JSON.stringify({
          baseVersion: 2,
          fields: { problem: "Ghi đè lúc API-30 đang cấp khóa", solution: "Giải pháp v1" },
        }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );

    const [lockResB, saveResB] = await Promise.all([lockFirstPromise, saveDuringLockPromise]);
    expect(lockResB.status).toBe(200);
    expect(saveResB.status).toBe(423);
    expect(((await saveResB.json()) as { errorCode: string }).errorCode).toBe("FIELD_LOCKED");
    expect(
      (await db.prisma.submission.findUniqueOrThrow({ where: { id: submissionId } }))
        .currentVersionNo,
    ).toBe(2);

    // 5. P1 cho API-33 (restoreVersion):
    // 5a. Khóa problem có trước -> API-33 khôi phục về v1 (làm đổi problem từ v2 về v1) trả 423 FIELD_LOCKED.
    const blockedRestoreBefore = await routes.restoreVersion(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions/1/restore`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ submissionId, version: "1" }) },
    );
    expect(blockedRestoreBefore.status).toBe(423);
    expect(((await blockedRestoreBefore.json()) as { errorCode: string }).errorCode).toBe(
      "FIELD_LOCKED",
    );

    // Nhả khóa để kiểm tra 2 thứ tự tranh chấp giữa API-33 và API-30.
    const unlockRes2 = await routes.unlockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks/problem`, {
        method: "DELETE",
        headers: memberAuth.headers,
      }),
      { params: Promise.resolve({ submissionId, fieldKey: "problem" }) },
    );
    expect(unlockRes2.status).toBe(204);

    // 5b. API-33 vào trước, đọc listActive (rỗng) rồi tạm dừng trong khi API-30 gọi đồng thời.
    const restoreTimeline: string[] = [];
    let markRestoreListed!: () => void;
    const restoreListed = new Promise<void>((resolve) => {
      markRestoreListed = resolve;
    });
    pauseAfterListMs = 150;
    const restoreOrderAStore: SubmissionFieldLockStore = {
      async acquireOrRenew(input) {
        const res = await baseStore.acquireOrRenew(input);
        restoreTimeline.push("api30:acquired");
        return res;
      },
      release: (input) => baseStore.release(input),
      async listActive(subId, now) {
        const locks = await baseStore.listActive(subId, now);
        restoreTimeline.push("restore:listActive");
        markRestoreListed();
        await new Promise((resolve) => setTimeout(resolve, pauseAfterListMs));
        return locks;
      },
    };
    const restoreOrderARoutes = buildRoutes({ fieldLockStore: () => restoreOrderAStore });

    const concurrentRestore = restoreOrderARoutes
      .restoreVersion(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions/1/restore`, {
          method: "POST",
          headers: leaderAuth.headers,
        }),
        { params: Promise.resolve({ submissionId, version: "1" }) },
      )
      .then((res) => {
        restoreTimeline.push(`api33:status=${res.status}`);
        return res;
      });

    await restoreListed;
    const concurrentLockDuringRestore = restoreOrderARoutes
      .lockField(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
          method: "POST",
          headers: memberAuth.headers,
          body: JSON.stringify({ fieldKey: "problem" }),
        }),
        { params: Promise.resolve({ submissionId }) },
      )
      .then((res) => {
        restoreTimeline.push(`api30:status=${res.status}`);
        return res;
      });

    const [restoreResA, lockDuringRestoreRes] = await Promise.all([
      concurrentRestore,
      concurrentLockDuringRestore,
    ]);
    expect(restoreResA.status).toBe(200);
    expect(lockDuringRestoreRes.status).toBe(200);
    expect(restoreTimeline.indexOf("api33:status=200")).toBeLessThan(
      restoreTimeline.indexOf("api30:acquired"),
    );

    // 5c. API-30 giữ khóa problem trước và giữ transaction trong khi API-33 (khôi phục về v2 làm đổi problem) gọi đồng thời -> 423 FIELD_LOCKED.
    const unlockRes3 = await routes.unlockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks/problem`, {
        method: "DELETE",
        headers: memberAuth.headers,
      }),
      { params: Promise.resolve({ submissionId, fieldKey: "problem" }) },
    );
    expect(unlockRes3.status).toBe(204);

    let markLockForRestoreAcquired!: () => void;
    const lockForRestoreAcquired = new Promise<void>((resolve) => {
      markLockForRestoreAcquired = resolve;
    });
    const restoreOrderBStore: SubmissionFieldLockStore = {
      async acquireOrRenew(input) {
        const res = await baseStore.acquireOrRenew(input);
        markLockForRestoreAcquired();
        await new Promise((resolve) => setTimeout(resolve, 150));
        return res;
      },
      release: (input) => baseStore.release(input),
      listActive: (subId, now) => baseStore.listActive(subId, now),
    };
    const restoreOrderBRoutes = buildRoutes({ fieldLockStore: () => restoreOrderBStore });

    const lockBeforeRestorePromise = restoreOrderBRoutes.lockField(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/field-locks`, {
        method: "POST",
        headers: memberAuth.headers,
        body: JSON.stringify({ fieldKey: "problem" }),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    await lockForRestoreAcquired;

    const concurrentRestoreBlocked = restoreOrderBRoutes.restoreVersion(
      new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/versions/2/restore`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ submissionId, version: "2" }) },
    );

    const [lockResRestoreB, restoreResB] = await Promise.all([
      lockBeforeRestorePromise,
      concurrentRestoreBlocked,
    ]);
    expect(lockResRestoreB.status).toBe(200);
    expect(restoreResB.status).toBe(423);
    expect(((await restoreResB.json()) as { errorCode: string }).errorCode).toBe("FIELD_LOCKED");
    expect(
      (await db.prisma.submission.findUniqueOrThrow({ where: { id: submissionId } }))
        .currentVersionNo,
    ).toBe(3);
  });
  it("API-29: chỉ cho phép snapshot trên 4 MiB khi rút ngắn hồ sơ cũ", async () => {
    const routes = buildRoutes();
    const { round, team, leader } = await setupTeamFixture();
    const leaderAuth = await loginAs(leader);
    const initRes = await routes.initSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
    );
    const { submissionId } = (await initRes.json()) as { submissionId: string };
    trackedSubmissionIds.add(submissionId);
    const fields = Object.fromEntries(
      Array.from({ length: 100 }, (_, i) => ["field" + i, "ệ".repeat(20000)]),
    ) as Record<string, string>;
    const save = (baseVersion: number) =>
      routes.saveDraft(
        new Request(WEB_ORIGIN, {
          method: "PATCH",
          headers: leaderAuth.headers,
          body: JSON.stringify({ baseVersion, fields }),
        }),
        { params: Promise.resolve({ submissionId }) },
      );
    const oversized = await routes.saveDraft(
      new Request(WEB_ORIGIN, {
        method: "PATCH",
        headers: leaderAuth.headers,
        body: " ".repeat(13 * 1024 * 1024 + 1),
      }),
      { params: Promise.resolve({ submissionId }) },
    );
    expect(oversized.status).toBe(413);
    expect((await save(0)).status).toBe(413);
    await db.prisma.submissionVersion.create({
      data: {
        submissionId,
        versionNo: 1,
        source: "AUTOSAVE",
        createdById: leader.id,
        content: { fields, links: [] },
      },
    });
    await db.prisma.submission.update({
      where: { id: submissionId },
      data: { currentVersionNo: 1 },
    });
    expect((await save(1)).status).toBe(413);
    fields.field0 = "ệ".repeat(19999);
    expect(Buffer.byteLength(JSON.stringify({ fields }))).toBeGreaterThan(4 * 1024 * 1024);
    expect((await save(1)).status).toBe(200);
    expect((await save(2)).status).toBe(413);
  });

  it("API-29/33: giảm hồ sơ cũ quá cỡ và giữ lịch sử ở hai ngưỡng", async () => {
    const routes = buildRoutes();
    const { round, team, leader } = await setupTeamFixture();
    const leaderAuth = await loginAs(leader);
    const initRes = await routes.initSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
    );
    const { submissionId } = (await initRes.json()) as { submissionId: string };
    trackedSubmissionIds.add(submissionId);
    const fields = Object.fromEntries(
      Array.from({ length: 26 }, (_, i) => ["field" + i, "a".repeat(20000)]),
    ) as Record<string, string>;
    const save = (baseVersion: number) =>
      routes.saveDraft(
        new Request(WEB_ORIGIN, {
          method: "PATCH",
          headers: leaderAuth.headers,
          body: JSON.stringify({ baseVersion, fields }),
        }),
        { params: Promise.resolve({ submissionId }) },
      );
    expect((await save(0)).status).toBe(400);
    await db.prisma.submissionVersion.create({
      data: {
        submissionId,
        versionNo: 1,
        source: "AUTOSAVE",
        createdById: leader.id,
        content: { fields, links: [] },
      },
    });
    await db.prisma.submission.update({
      where: { id: submissionId },
      data: { currentVersionNo: 1 },
    });
    expect((await save(1)).status).toBe(400);
    fields.field0 = "a".repeat(19999);
    expect((await save(1)).status).toBe(200);
    fields.field0 = "";
    expect((await save(2)).status).toBe(200);
    await db.prisma.submissionVersion.createMany({
      data: Array.from({ length: 250 }, (_, i) => ({
        submissionId,
        versionNo: i + 4,
        source: i < 50 ? "LOCAL_RECOVERY" : "MANUAL",
        createdById: leader.id,
        content: { fields: {}, links: [] },
      })),
    });
    const conflict = await save(1);
    const restore = await routes.restoreVersion(
      new Request(WEB_ORIGIN, { method: "POST", headers: leaderAuth.headers }),
      { params: Promise.resolve({ submissionId, version: "1" }) },
    );
    for (const res of [conflict, restore]) {
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ errorCode: "VERSION_LIMIT_REACHED" });
    }
    expect(await db.prisma.submissionVersion.count({ where: { submissionId } })).toBe(253);
  });
  it("API-29: giữ 200 bản AUTOSAVE mới nhất, không xóa MANUAL và LOCAL_RECOVERY (T-112 M-3)", async () => {
    const routes = buildRoutes();
    const { round, team, leader } = await setupTeamFixture();
    const leaderAuth = await loginAs(leader);
    const initRes = await routes.initSub(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
    );
    const { submissionId } = (await initRes.json()) as { submissionId: string };
    trackedSubmissionIds.add(submissionId);
    const save = (baseVersion: number) =>
      routes.saveDraft(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
          method: "PATCH",
          headers: leaderAuth.headers,
          body: JSON.stringify({ baseVersion, fields: { problem: `v${baseVersion + 1}` } }),
        }),
        { params: Promise.resolve({ submissionId }) },
      );
    expect((await save(0)).status).toBe(200);
    const v1 = await db.prisma.submissionVersion.findUniqueOrThrow({
      where: { submissionId_versionNo: { submissionId, versionNo: 1 } },
      select: { content: true },
    });
    // v1 AUTOSAVE thật, v2 MANUAL, v3 LOCAL_RECOVERY, v4..v202 AUTOSAVE: đúng 200 bản AUTOSAVE.
    const seeded = Array.from({ length: 201 }, (_, index) => {
      const versionNo = index + 2;
      const source = versionNo === 2 ? "MANUAL" : versionNo === 3 ? "LOCAL_RECOVERY" : "AUTOSAVE";
      return {
        submissionId,
        versionNo,
        source,
        content: v1.content as object,
        createdById: leader.id,
      };
    });
    await db.prisma.submissionVersion.createMany({ data: seeded });
    await db.prisma.submission.update({
      where: { id: submissionId },
      data: { currentVersionNo: 202 },
    });

    expect((await save(202)).status).toBe(200);

    const rows = await db.prisma.submissionVersion.findMany({
      where: { submissionId },
      select: { versionNo: true, source: true },
    });
    const autosaves = rows.filter((row) => row.source === "AUTOSAVE").map((row) => row.versionNo);
    expect(autosaves).toHaveLength(200);
    expect(autosaves).not.toContain(1);
    expect(autosaves).toContain(203);
    expect(rows).toEqual(
      expect.arrayContaining([
        { versionNo: 2, source: "MANUAL" },
        { versionNo: 3, source: "LOCAL_RECOVERY" },
      ]),
    );
  });
});

it("keeps a second editor tab locked after the first releases", async () => {
  const store = createRedisSubmissionFieldLockStore(redis);
  const input = {
    submissionId: randomUUID(),
    fieldKey: "summary",
    userId: randomUUID(),
    userName: "A",
    now: new Date(),
  };
  const first = { ...input, editorId: randomUUID() };
  const second = { ...input, editorId: randomUUID() };
  await store.acquireOrRenew(first);
  await store.acquireOrRenew(second);
  expect(await store.release(first)).toBe("RETAINED");
  expect((await store.renew(first)).status).toBe("NOT_FOUND");
  expect((await store.renew(second)).status).toBe("RENEWED");
  expect((await store.acquireOrRenew({ ...input, userId: randomUUID() })).acquired).toBe(false);
  expect(await store.release(second)).toBe("RELEASED");
});
