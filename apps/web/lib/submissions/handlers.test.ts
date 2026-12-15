import { describe, expect, it, vi } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, deriveCsrfToken, hashToken } from "@/lib/auth/session";

import {
  acquireSubmissionFieldLockEndpoint,
  initRoundSubmissionEndpoint,
  listSubmissionVersionsEndpoint,
  openRoundSubmissionEndpoint,
  releaseSubmissionFieldLockEndpoint,
  restoreSubmissionVersionEndpoint,
  saveSubmissionDraftEndpoint,
} from "./endpoints";
import type { SubmissionFieldLockStore } from "./field-locks";
import {
  createAcquireSubmissionFieldLockHandler,
  createInitRoundSubmissionHandler,
  createListSubmissionVersionsHandler,
  createOpenRoundSubmissionHandler,
  createReleaseSubmissionFieldLockHandler,
  createRestoreSubmissionVersionHandler,
  createSaveSubmissionDraftHandler,
  type SubmissionDeps,
} from "./handlers";

const FAKE_USER_ID = "01940000-0000-7000-8000-000000000010";
const FAKE_TEAM_ID = "01940000-0000-7000-8000-000000000020";
const FAKE_ROUND_ID = "01940000-0000-7000-8000-000000000030";
const FAKE_COMP_ID = "01940000-0000-7000-8000-000000000040";
const FAKE_SUB_ID = "01940000-0000-7000-8000-000000000050";
const FAKE_SESSION_TOKEN = "fake-session-token-t055";
const FAKE_CSRF_TOKEN = deriveCsrfToken(FAKE_SESSION_TOKEN);
const NOW = new Date("2027-01-05T10:00:00.000Z");

function makeFakeSession() {
  return {
    id: "sess-t055",
    userId: FAKE_USER_ID,
    csrfSecretHash: hashToken(FAKE_CSRF_TOKEN),
    idleTimeoutMinutes: null,
    lastSeenAt: new Date("2027-01-05T09:59:50.000Z"),
    expiresAt: new Date("2027-01-12T10:00:00.000Z"),
    absoluteExpiresAt: new Date("2027-02-04T10:00:00.000Z"),
    revokedAt: null,
    user: {
      id: FAKE_USER_ID,
      fullName: "Nguyễn Sinh Viên",
      systemRole: "STUDENT",
      accountStatus: "ACTIVE",
      verificationStatus: "DOMAIN_VERIFIED",
      universityId: "01940000-0000-7000-8000-000000000099",
      studentCode: null,
      anonymizedAt: null,
    },
  };
}

describe("OpenAPI & Zod validation nhóm Bài nộp (T-055)", () => {
  it("đăng ký đầy đủ API-28..33 và API-167 vào tài liệu OpenAPI 3.1 hợp lệ", () => {
    const doc = buildOpenApiDocument(apiEndpoints);

    const api28 = doc.paths?.["/api/v1/teams/{teamId}/rounds/{roundId}/submission"]?.get;
    const api167 = doc.paths?.["/api/v1/teams/{teamId}/rounds/{roundId}/submission"]?.post;
    const api29 = doc.paths?.["/api/v1/submissions/{submissionId}/draft"]?.patch;
    const api30 = doc.paths?.["/api/v1/submissions/{submissionId}/field-locks"]?.post;
    const api31 = doc.paths?.["/api/v1/submissions/{submissionId}/field-locks/{fieldKey}"]?.delete;
    const api32 = doc.paths?.["/api/v1/submissions/{submissionId}/versions"]?.get;
    const api33 =
      doc.paths?.["/api/v1/submissions/{submissionId}/versions/{version}/restore"]?.post;

    expect(api28?.operationId).toBe("API-28");
    expect(api167?.operationId).toBe("API-167");
    expect(api29?.operationId).toBe("API-29");
    expect(api30?.operationId).toBe("API-30");
    expect(api31?.operationId).toBe("API-31");
    expect(api32?.operationId).toBe("API-32");
    expect(api33?.operationId).toBe("API-33");

    const api167Responses = api167?.responses ?? {};
    expect(Object.keys(api167Responses)).toEqual(
      expect.arrayContaining(["200", "201", "400", "401", "403", "404", "409", "500"]),
    );
    const r200 = api167Responses["200"] as
      { content?: { "application/json"?: { schema?: unknown } } } | undefined;
    const r201 = api167Responses["201"] as
      { content?: { "application/json"?: { schema?: unknown } } } | undefined;
    expect(r200?.content?.["application/json"]?.schema).toBeDefined();
    expect(r200?.content?.["application/json"]?.schema).toEqual(
      r201?.content?.["application/json"]?.schema,
    );
    expect(Object.keys(api29?.responses ?? {})).toEqual(
      expect.arrayContaining(["200", "400", "401", "403", "404", "409", "423", "500", "503"]),
    );
    expect(Object.keys(api30?.responses ?? {})).toEqual(
      expect.arrayContaining(["200", "400", "401", "403", "404", "409", "423", "500", "503"]),
    );
    expect(Object.keys(api33?.responses ?? {})).toEqual(
      expect.arrayContaining(["200", "400", "401", "403", "404", "409", "423", "500", "503"]),
    );

    const versionParam = (
      (api33?.parameters ?? []) as { name: string; in: string; schema: Record<string, unknown> }[]
    ).find((p) => p.in === "path" && p.name === "version");
    expect(versionParam?.schema).toMatchObject({ type: "integer", minimum: 1 });
  });

  it("từ chối đầu vào sai bằng 400 VALIDATION_ERROR trước khi chạm CSDL hoặc Redis", async () => {
    const unusedDeps: SubmissionDeps = {
      prisma: () => {
        throw new Error("Không được gọi Prisma khi Zod validation lỗi");
      },
      now: () => NOW,
      fieldLockStore: () => {
        throw new Error("Không được gọi Redis khi Zod validation lỗi");
      },
    };

    const getSub = apiRoute(
      openRoundSubmissionEndpoint,
      createOpenRoundSubmissionHandler(unusedDeps),
    );
    const initSub = apiRoute(
      initRoundSubmissionEndpoint,
      createInitRoundSubmissionHandler(unusedDeps),
    );
    const saveDraft = apiRoute(
      saveSubmissionDraftEndpoint,
      createSaveSubmissionDraftHandler(unusedDeps),
    );
    const lockField = apiRoute(
      acquireSubmissionFieldLockEndpoint,
      createAcquireSubmissionFieldLockHandler(unusedDeps),
    );
    const unlockField = apiRoute(
      releaseSubmissionFieldLockEndpoint,
      createReleaseSubmissionFieldLockHandler(unusedDeps),
    );
    const listVersions = apiRoute(
      listSubmissionVersionsEndpoint,
      createListSubmissionVersionsHandler(unusedDeps),
    );
    const restoreVersion = apiRoute(
      restoreSubmissionVersionEndpoint,
      createRestoreSubmissionVersionHandler(unusedDeps),
    );

    const badTeamRound = await getSub(
      new Request("http://localhost:3000/api/v1/teams/bad/rounds/bad/submission"),
      { params: Promise.resolve({ teamId: "bad", roundId: "bad" }) },
    );
    expect(badTeamRound.status).toBe(400);

    const badInit = await initSub(
      new Request("http://localhost:3000/api/v1/teams/bad/rounds/bad/submission", {
        method: "POST",
      }),
      { params: Promise.resolve({ teamId: "bad", roundId: "bad" }) },
    );
    expect(badInit.status).toBe(400);

    // HTTP link không phải https:// bị chặn ngay ở Zod.
    const httpLinkRes = await saveDraft(
      new Request(`http://localhost:3000/api/v1/submissions/${FAKE_SUB_ID}/draft`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          baseVersion: 0,
          fields: { summary: "ok" },
          links: [{ fieldKey: "deck", url: "http://example.com/deck" }],
        }),
      }),
      { params: Promise.resolve({ submissionId: FAKE_SUB_ID }) },
    );
    expect(httpLinkRes.status).toBe(400);

    // Trùng fieldKey trong links hoặc fieldKey chứa ':' bị chặn.
    const dupLinksRes = await saveDraft(
      new Request(`http://localhost:3000/api/v1/submissions/${FAKE_SUB_ID}/draft`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          baseVersion: -1,
          fields: { "bad:key": "text" },
          links: [
            { fieldKey: "deck", url: "https://docs.google.com/1" },
            { fieldKey: "deck", url: "https://docs.google.com/2" },
          ],
        }),
      }),
      { params: Promise.resolve({ submissionId: FAKE_SUB_ID }) },
    );
    expect(dupLinksRes.status).toBe(400);

    // Từ chối field key chứa khoảng trắng đầu/cuối (tránh gộp âm thầm {"title"," title "}) và ký tự NUL.
    const whitespaceKeyRes = await saveDraft(
      new Request(`http://localhost:3000/api/v1/submissions/${FAKE_SUB_ID}/draft`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          baseVersion: 0,
          fields: { title: "A", " title ": "B" },
        }),
      }),
      { params: Promise.resolve({ submissionId: FAKE_SUB_ID }) },
    );
    expect(whitespaceKeyRes.status).toBe(400);

    const nulCharRes = await saveDraft(
      new Request(`http://localhost:3000/api/v1/submissions/${FAKE_SUB_ID}/draft`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          baseVersion: 0,
          fields: { title: "a\u0000b" },
        }),
      }),
      { params: Promise.resolve({ submissionId: FAKE_SUB_ID }) },
    );
    expect(nulCharRes.status).toBe(400);
    const nulBody = (await nulCharRes.json()) as {
      errorCode: string;
      details?: { fields?: { field: string }[] };
    };
    expect(nulBody.errorCode).toBe("VALIDATION_ERROR");
    expect(nulBody.details?.fields?.some((f) => f.field === "fields.title")).toBe(true);

    const nulLinkRes = await saveDraft(
      new Request(`http://localhost:3000/api/v1/submissions/${FAKE_SUB_ID}/draft`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          baseVersion: 0,
          fields: { title: "Hợp lệ" },
          links: [{ fieldKey: "repo", url: "https://github.com/org/a\u0000b" }],
        }),
      }),
      { params: Promise.resolve({ submissionId: FAKE_SUB_ID }) },
    );
    expect(nulLinkRes.status).toBe(400);
    const nulLinkBody = (await nulLinkRes.json()) as {
      errorCode: string;
      details?: { fields?: { field: string }[] };
    };
    expect(nulLinkBody.errorCode).toBe("VALIDATION_ERROR");
    expect(nulLinkBody.details?.fields?.some((f) => f.field === "links.0.url")).toBe(true);

    const badLockKey = await lockField(
      new Request(`http://localhost:3000/api/v1/submissions/${FAKE_SUB_ID}/field-locks`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fieldKey: "bad key!" }),
      }),
      { params: Promise.resolve({ submissionId: FAKE_SUB_ID }) },
    );
    expect(badLockKey.status).toBe(400);

    const badUnlockKey = await unlockField(
      new Request(`http://localhost:3000/api/v1/submissions/${FAKE_SUB_ID}/field-locks/bad:key`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ submissionId: FAKE_SUB_ID, fieldKey: "bad:key" }) },
    );
    expect(badUnlockKey.status).toBe(400);

    const badPage = await listVersions(
      new Request(`http://localhost:3000/api/v1/submissions/${FAKE_SUB_ID}/versions?size=999`),
      { params: Promise.resolve({ submissionId: FAKE_SUB_ID }) },
    );
    expect(badPage.status).toBe(400);

    for (const badVer of ["0", "-2", "1.5", "abc"]) {
      const badRestore = await restoreVersion(
        new Request(
          `http://localhost:3000/api/v1/submissions/${FAKE_SUB_ID}/versions/${badVer}/restore`,
          { method: "POST" },
        ),
        { params: Promise.resolve({ submissionId: FAKE_SUB_ID, version: badVer }) },
      );
      expect(badRestore.status).toBe(400);
    }
  });
});

describe("Xử lý lỗi Redis và hook đồng bộ (T-055)", () => {
  it("API-30/31 trả 503 SERVICE_NOT_READY khi Redis lỗi; API-28 trả fieldLocks=[] và hook lỗi không làm hỏng 200", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const session = makeFakeSession();
    const fakePrisma: Record<string, unknown> = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(fakePrisma)),
      authSession: { findUnique: vi.fn().mockResolvedValue(session) },
      team: {
        findUnique: vi.fn().mockResolvedValue({
          id: FAKE_TEAM_ID,
          competitionId: FAKE_COMP_ID,
          status: "RECRUITING",
          competition: { status: "PUBLISHED" },
          members: [{ id: "m-1" }],
        }),
      },
      round: {
        findUnique: vi.fn().mockResolvedValue({
          id: FAKE_ROUND_ID,
          competitionId: FAKE_COMP_ID,
          seq: 1,
          status: "OPEN",
          submissionDeadline: new Date("2027-01-10T10:00:00.000Z"),
        }),
      },
      submission: {
        findUnique: vi.fn().mockResolvedValue({
          id: FAKE_SUB_ID,
          status: "DRAFT",
          currentVersionNo: 0,
          submittedVersionNo: null,
          submittedAt: null,
          linkFixDeadline: null,
          round: {
            seq: 1,
            status: "OPEN",
            submissionDeadline: new Date("2027-01-10T10:00:00.000Z"),
            competition: { status: "PUBLISHED" },
          },
          team: {
            id: FAKE_TEAM_ID,
            competitionId: FAKE_COMP_ID,
            status: "RECRUITING",
            members: [{ id: "m-1" }],
          },
          links: [],
          files: [],
        }),
        findFirst: vi.fn().mockResolvedValue({ id: FAKE_SUB_ID }),
      },
    };

    const brokenStore: SubmissionFieldLockStore = {
      acquireOrRenew: vi.fn().mockRejectedValue(new Error("Redis ECONNREFUSED")),
      release: vi.fn().mockRejectedValue(new Error("Redis ECONNREFUSED")),
      listActive: vi.fn().mockRejectedValue(new Error("Redis ECONNREFUSED")),
    };

    // 1. API-28 hạ cấp an toàn về fieldLocks: [] khi Redis lỗi đọc.
    const getSub = apiRoute(
      openRoundSubmissionEndpoint,
      createOpenRoundSubmissionHandler({
        prisma: () => fakePrisma as unknown as ReturnType<SubmissionDeps["prisma"]>,
        now: () => NOW,
        fieldLockStore: () => brokenStore,
      }),
    );
    const openRes = await getSub(
      new Request(
        `http://localhost:3000/api/v1/teams/${FAKE_TEAM_ID}/rounds/${FAKE_ROUND_ID}/submission`,
        { headers: { cookie: `${SESSION_COOKIE}=${FAKE_SESSION_TOKEN}` } },
      ),
      { params: Promise.resolve({ teamId: FAKE_TEAM_ID, roundId: FAKE_ROUND_ID }) },
    );
    expect(openRes.status).toBe(200);
    expect(await openRes.json()).toMatchObject({
      submissionId: FAKE_SUB_ID,
      fieldLocks: [],
    });

    // 2. API-30 & API-31 trả 503 SERVICE_NOT_READY khi Redis không khả dụng.
    const lockField = apiRoute(
      acquireSubmissionFieldLockEndpoint,
      createAcquireSubmissionFieldLockHandler({
        prisma: () => fakePrisma as unknown as ReturnType<SubmissionDeps["prisma"]>,
        now: () => NOW,
        fieldLockStore: () => brokenStore,
      }),
    );
    const lockErr = await lockField(
      new Request(`http://localhost:3000/api/v1/submissions/${FAKE_SUB_ID}/field-locks`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: `${SESSION_COOKIE}=${FAKE_SESSION_TOKEN}`,
          [CSRF_HEADER]: FAKE_CSRF_TOKEN,
        },
        body: JSON.stringify({ fieldKey: "summary" }),
      }),
      { params: Promise.resolve({ submissionId: FAKE_SUB_ID }) },
    );
    expect(lockErr.status).toBe(503);
    expect(((await lockErr.json()) as { errorCode: string }).errorCode).toBe("SERVICE_NOT_READY");

    const unlockField = apiRoute(
      releaseSubmissionFieldLockEndpoint,
      createReleaseSubmissionFieldLockHandler({
        prisma: () => fakePrisma as unknown as ReturnType<SubmissionDeps["prisma"]>,
        now: () => NOW,
        fieldLockStore: () => brokenStore,
      }),
    );
    const unlockErr = await unlockField(
      new Request(`http://localhost:3000/api/v1/submissions/${FAKE_SUB_ID}/field-locks/summary`, {
        method: "DELETE",
        headers: {
          cookie: `${SESSION_COOKIE}=${FAKE_SESSION_TOKEN}`,
          [CSRF_HEADER]: FAKE_CSRF_TOKEN,
        },
      }),
      { params: Promise.resolve({ submissionId: FAKE_SUB_ID, fieldKey: "summary" }) },
    );
    expect(unlockErr.status).toBe(503);

    // 3. Hook đồng bộ T-056 lỗi không làm hỏng phản hồi 200 của API-30.
    const workingStore: SubmissionFieldLockStore = {
      acquireOrRenew: vi.fn().mockResolvedValue({
        acquired: true,
        lock: {
          fieldKey: "summary",
          lockedByUserId: FAKE_USER_ID,
          lockedBy: "Nguyễn Sinh Viên",
          expiresAt: "2027-01-05T10:01:00.000Z",
        },
      }),
      release: vi.fn().mockResolvedValue("RELEASED"),
      listActive: vi.fn().mockResolvedValue([]),
    };
    const lockWithBrokenHook = apiRoute(
      acquireSubmissionFieldLockEndpoint,
      createAcquireSubmissionFieldLockHandler({
        prisma: () => fakePrisma as unknown as ReturnType<SubmissionDeps["prisma"]>,
        now: () => NOW,
        fieldLockStore: () => workingStore,
        onFieldLockChanged: () => {
          throw new Error("Socket.IO offline");
        },
      }),
    );
    const hookRes = await lockWithBrokenHook(
      new Request(`http://localhost:3000/api/v1/submissions/${FAKE_SUB_ID}/field-locks`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: `${SESSION_COOKIE}=${FAKE_SESSION_TOKEN}`,
          [CSRF_HEADER]: FAKE_CSRF_TOKEN,
        },
        body: JSON.stringify({ fieldKey: "summary" }),
      }),
      { params: Promise.resolve({ submissionId: FAKE_SUB_ID }) },
    );
    expect(hookRes.status).toBe(200);
    expect(await hookRes.json()).toEqual({
      fieldKey: "summary",
      expiresAt: "2027-01-05T10:01:00.000Z",
    });

    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });
});
