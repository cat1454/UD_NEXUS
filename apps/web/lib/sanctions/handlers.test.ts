import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import type { PrismaClient } from "@ud-nexus/db";

import { createAppealEndpoint, listMySanctionsEndpoint } from "./endpoints";
import { createAppealHandler, createListMySanctionsHandler } from "./handlers";

const { requireSession } = vi.hoisted(() => ({ requireSession: vi.fn() }));
vi.mock("@/lib/auth/guard", () => ({ requireSession }));

const now = new Date("2026-12-22T00:00:00.000Z");
const sanctionId = "019b3c00-0000-7000-8000-000000000001";
const appealId = "019b3c00-0000-7000-8000-000000000002";
const userId = "019b3c00-0000-7000-8000-000000000003";
const tx = {
  sanction: { findFirst: vi.fn() },
  appeal: { findUnique: vi.fn(), create: vi.fn() },
};
const prismaMock = {
  $transaction: vi.fn(async (run: (client: typeof tx) => Promise<unknown>) => run(tx)),
  sanction: { findMany: vi.fn() },
};
const prisma = prismaMock as unknown as PrismaClient;
const deps = { prisma: () => prisma, now: () => now };

function request(method: string, url: string, body?: unknown) {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function errorBody(response: Response): Promise<{ errorCode: string; hint: string }> {
  return (await response.json()) as { errorCode: string; hint: string };
}

const appeal = apiRoute(createAppealEndpoint, createAppealHandler(deps));
const list = apiRoute(listMySanctionsEndpoint, createListMySanctionsHandler(deps));

beforeEach(() => {
  vi.clearAllMocks();
  requireSession.mockResolvedValue({ userId, user: { id: userId, accountStatus: "SUSPENDED" } });
  tx.sanction.findFirst.mockResolvedValue({ id: sanctionId });
  tx.appeal.findUnique.mockResolvedValue(null);
  tx.appeal.create.mockResolvedValue({ id: appealId, status: "PENDING" });
  prismaMock.$transaction.mockImplementation(async (run: (client: typeof tx) => Promise<unknown>) =>
    run(tx),
  );
  prismaMock.sanction.findMany.mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

describe("API-71/API-72", () => {
  it("registers both operations in OpenAPI", () => {
    const document = buildOpenApiDocument(apiEndpoints);
    expect(document.paths?.["/api/v1/sanctions/{sanctionId}/appeals"]?.post?.operationId).toBe(
      "API-71",
    );
    expect(document.paths?.["/api/v1/me/sanctions"]?.get?.operationId).toBe("API-72");
  });

  it("creates an appeal only for the sanction owner using the suspended appeal scope", async () => {
    const response = await appeal(
      request("POST", `/api/v1/sanctions/${sanctionId}/appeals`, {
        explanation: "Tôi đề nghị xem xét.",
      }),
      { params: Promise.resolve({ sanctionId }) },
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ appealId, status: "PENDING" });
    expect(requireSession).toHaveBeenCalledWith(prisma, expect.any(Request), now, {
      allowSuspended: true,
    });
    expect(tx.sanction.findFirst).toHaveBeenCalledWith({
      where: { id: sanctionId, userId },
      select: { id: true },
    });
    expect(tx.appeal.create).toHaveBeenCalledWith({
      data: { sanctionId, userId, statement: "Tôi đề nghị xem xét." },
      select: { id: true, status: true },
    });
  });

  it("returns catalog NOT_FOUND when the sanction is absent or owned by another account", async () => {
    tx.sanction.findFirst.mockResolvedValue(null);
    const response = await appeal(
      request("POST", `/api/v1/sanctions/${sanctionId}/appeals`, { explanation: "Khiếu nại." }),
      { params: Promise.resolve({ sanctionId }) },
    );
    expect(response.status).toBe(404);
    const error = await errorBody(response);
    expect(error.errorCode).toBe("NOT_FOUND");
    expect(error.hint).toBe("Kiểm tra lại đường dẫn hoặc quay về trang danh sách.");
    expect(tx.appeal.create).not.toHaveBeenCalled();
  });

  it("returns the catalog duplicate error both for a prior appeal and a concurrent unique conflict", async () => {
    tx.appeal.findUnique.mockResolvedValue({ id: appealId });
    const existing = await appeal(
      request("POST", `/api/v1/sanctions/${sanctionId}/appeals`, { explanation: "Khiếu nại." }),
      { params: Promise.resolve({ sanctionId }) },
    );
    expect(existing.status).toBe(409);
    const existingError = await errorBody(existing);
    expect(existingError.errorCode).toBe("APPEAL_ALREADY_SUBMITTED");
    expect(existingError.hint).toBe("Theo dõi kết quả khiếu nại trong trung tâm thông báo.");

    tx.appeal.findUnique.mockResolvedValue(null);
    tx.appeal.create.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    const concurrent = await appeal(
      request("POST", `/api/v1/sanctions/${sanctionId}/appeals`, { explanation: "Khiếu nại." }),
      { params: Promise.resolve({ sanctionId }) },
    );
    expect(concurrent.status).toBe(409);
    expect((await errorBody(concurrent)).errorCode).toBe("APPEAL_ALREADY_SUBMITTED");
  });

  it("lists only the current account's sanctions and exposes no user or issuer identifiers", async () => {
    prismaMock.sanction.findMany.mockResolvedValue([
      {
        id: sanctionId,
        level: "ACCOUNT_LOCK",
        reason: "Lý do chế tài",
        startsAt: now,
        endsAt: null,
        appeal: { status: "PENDING" },
      },
    ]);
    const response = await list(request("GET", "/api/v1/me/sanctions"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(prismaMock.sanction.findMany).toHaveBeenCalledWith({
      where: { userId },
      orderBy: [{ startsAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        level: true,
        reason: true,
        startsAt: true,
        endsAt: true,
        appeal: { select: { status: true } },
      },
    });
    const body = await response.text();
    expect(body).toContain('"appealStatus":"PENDING"');
    expect(body).not.toContain("userId");
    expect(body).not.toContain("issuedById");
    expect(body).not.toContain(userId);
  });
});
