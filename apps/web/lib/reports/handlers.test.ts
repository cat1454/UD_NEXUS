import { afterEach, describe, expect, it, vi } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";

import { createReportEndpoint } from "./endpoint";
import { createReportHandler } from "./handlers";

const {
  requireSession,
  createDropMessageReport,
  createSavedConnectionMessageReport,
  createFeedReport,
} = vi.hoisted(() => ({
  requireSession: vi.fn(),
  createDropMessageReport: vi.fn(),
  createFeedReport: vi.fn(),
  createSavedConnectionMessageReport: vi.fn(),
}));

vi.mock("@/lib/auth/guard", () => ({ requireSession }));
vi.mock("@ud-nexus/db", () => ({
  createDropMessageReport,
  createSavedConnectionMessageReport,
  createFeedReport,
}));

const now = new Date("2026-12-16T00:00:00.000Z");
const limiter = { hit: vi.fn().mockResolvedValue({ allowed: true }) };
const prisma = {} as never;
requireSession.mockResolvedValue({ user: { id: "reporter-id" } });

function post(body: unknown) {
  const handler = createReportHandler({
    prisma: () => prisma,
    limiter: () => limiter,
    now: () => now,
  });
  return apiRoute(
    createReportEndpoint,
    handler,
  )(
    new Request("http://localhost/api/v1/reports", {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrf-token": "valid" },
      body: JSON.stringify(body),
    }),
  );
}

afterEach(() => {
  vi.clearAllMocks();
  limiter.hit.mockResolvedValue({ allowed: true });
  requireSession.mockResolvedValue({ user: { id: "reporter-id" } });
});

describe("API-69 report handler", () => {
  it("registers API-69 in the OpenAPI document", () => {
    const document = buildOpenApiDocument(apiEndpoints);
    expect(document.paths?.["/api/v1/reports"]?.post?.operationId).toBe("API-69");
  });

  it("requires an active account and supports only current DROP_MESSAGE target data", async () => {
    requireSession.mockResolvedValue({ user: { id: "reporter-id" } });
    createDropMessageReport.mockResolvedValue({
      kind: "CREATED",
      id: "019b2b22-0000-7000-8000-000000000001",
      status: "OPEN",
    });
    const response = await post({
      targetType: "DROP_MESSAGE",
      targetId: "019b2b22-0000-7000-8000-000000000002",
      reason: "SPAM",
    });
    expect(response.status).toBe(201);
    expect(requireSession).toHaveBeenCalledWith(prisma, expect.any(Request), now, {
      requireActive: true,
    });
    expect(createDropMessageReport).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ reporterId: "reporter-id" }),
    );

    const unsupported = await post({
      targetType: "FEED_CONNECTION_MESSAGE",
      targetId: "019b2b22-0000-7000-8000-000000000003",
      reason: "SPAM",
    });
    expect(unsupported.status).toBe(400);
    expect(createDropMessageReport).toHaveBeenCalledTimes(1);
  });

  it.each(["FEED_POST", "FEED_COMMENT"] as const)(
    "dispatches %s to feed reporting",
    async (targetType) => {
      createFeedReport.mockResolvedValue({
        kind: "CREATED",
        id: "019b2b22-0000-7000-8000-000000000004",
        status: "OPEN",
      });
      const response = await post({
        targetType,
        targetId: "019b2b22-0000-7000-8000-000000000005",
        reason: "SPAM",
      });
      expect(response.status).toBe(201);
      expect(createFeedReport).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ targetType, reporterId: "reporter-id" }),
      );
    },
  );

  it("dispatches SAVED reports to the participant and retention aware database path", async () => {
    createSavedConnectionMessageReport.mockResolvedValue({
      kind: "CREATED",
      id: "019b2b22-0000-7000-8000-000000000004",
      status: "OPEN",
    });
    const response = await post({
      targetType: "SAVED_CONNECTION_MESSAGE",
      targetId: "019b2b22-0000-7000-8000-000000000005",
      reason: "HARASSMENT",
    });
    expect(response.status).toBe(201);
    expect(createSavedConnectionMessageReport).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ reporterId: "reporter-id" }),
    );
  });

  it("uses the catalog duplicate error and account scoped rate limit", async () => {
    createDropMessageReport.mockResolvedValue({ kind: "DUPLICATE" });
    const body = {
      targetType: "DROP_MESSAGE",
      targetId: "019b2b22-0000-7000-8000-000000000002",
      reason: "OTHER",
    };
    const duplicate = await post(body);
    expect(duplicate.status).toBe(409);
    const duplicateBody = (await duplicate.json()) as unknown as { errorCode: string };
    expect(duplicateBody.errorCode).toBe("REPORT_DUPLICATE");
    expect(limiter.hit).toHaveBeenCalledWith(
      { name: "report", limit: 20, windowSeconds: 3600 },
      "user:reporter-id",
    );

    limiter.hit.mockResolvedValue({ allowed: false, retryAfterSeconds: 120 });
    const limited = await post(body);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("120");
    expect(createDropMessageReport).toHaveBeenCalledTimes(1);
  });
});
