import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import * as endpoints from "./endpoints";
import * as handlers from "./handlers";

const now = new Date("2026-12-22T00:00:00.000Z");
let db: IsolatedTestDatabase;
let factories: TestFactories;
beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t101_sanctions");
  factories = createTestFactories(db.prisma);
});
beforeEach(async () => db.reset());
afterAll(async () => db?.drop());

const deps: handlers.SanctionDeps = { prisma: () => db.prisma, now: () => now };
const appeal = apiRoute(endpoints.createAppealEndpoint, handlers.createAppealHandler(deps));
const list = apiRoute(
  endpoints.listMySanctionsEndpoint,
  handlers.createListMySanctionsHandler(deps),
);

async function login(userId: string, systemRole: string) {
  const { token } = await createSession(db.prisma, {
    userId,
    systemRole,
    userAgent: "vitest",
    now,
  });
  return token;
}

function request(token: string, method: string, body?: unknown) {
  return new Request("http://localhost/api/v1/me/sanctions", {
    method,
    headers: {
      cookie: `${SESSION_COOKIE}=${token}`,
      [CSRF_HEADER]: deriveCsrfToken(token),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function errorCode(response: Response): Promise<string> {
  return ((await response.json()) as { errorCode: string }).errorCode;
}

async function sanction(userId: string, issuerId: string) {
  return db.prisma.sanction.create({
    data: {
      userId,
      issuedById: issuerId,
      level: "ACCOUNT_LOCK",
      reason: "Quyết định kiểm thử",
      startsAt: now,
    },
  });
}

describe("API-71/API-72 PostgreSQL permissions and concurrency", () => {
  it("allows the owner to appeal once and hides a different user's sanction as NOT_FOUND", async () => {
    const owner = await factories.user();
    const other = await factories.user();
    const issuer = await factories.user({ systemRole: "ADMIN" });
    const ownSanction = await sanction(owner.id, issuer.id);
    const otherSanction = await sanction(other.id, issuer.id);
    const token = await login(owner.id, owner.systemRole);

    const forbidden = await appeal(
      request(token, "POST", { explanation: "Không phải chế tài của tôi." }),
      { params: Promise.resolve({ sanctionId: otherSanction.id }) },
    );
    expect(forbidden.status).toBe(404);
    expect(await errorCode(forbidden)).toBe("NOT_FOUND");
    expect(await db.prisma.appeal.count()).toBe(0);

    const created = await appeal(
      request(token, "POST", { explanation: "Đề nghị xem xét lại quyết định." }),
      { params: Promise.resolve({ sanctionId: ownSanction.id }) },
    );
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ status: "PENDING" });
    const duplicate = await appeal(request(token, "POST", { explanation: "Gửi lại khiếu nại." }), {
      params: Promise.resolve({ sanctionId: ownSanction.id }),
    });
    expect(duplicate.status).toBe(409);
    expect(await errorCode(duplicate)).toBe("APPEAL_ALREADY_SUBMITTED");
    expect(await db.prisma.appeal.count({ where: { sanctionId: ownSanction.id } })).toBe(1);
  });

  it("uses the sanction unique constraint to arbitrate simultaneous appeal submissions", async () => {
    const owner = await factories.user();
    const issuer = await factories.user({ systemRole: "ADMIN" });
    const target = await sanction(owner.id, issuer.id);
    const token = await login(owner.id, owner.systemRole);
    const send = () =>
      appeal(request(token, "POST", { explanation: "Đề nghị xem xét." }), {
        params: Promise.resolve({ sanctionId: target.id }),
      });

    const responses = await Promise.all([send(), send()]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await db.prisma.appeal.count({ where: { sanctionId: target.id } })).toBe(1);
  });

  it("allows API-71/API-72 in suspended appeal scope while the default session guard still rejects other routes", async () => {
    const owner = await factories.user({ accountStatus: "SUSPENDED" });
    const issuer = await factories.user({ systemRole: "ADMIN" });
    const target = await sanction(owner.id, issuer.id);
    const token = await login(owner.id, owner.systemRole);

    const created = await appeal(
      request(token, "POST", { explanation: "Đề nghị khôi phục tài khoản." }),
      { params: Promise.resolve({ sanctionId: target.id }) },
    );
    expect(created.status).toBe(201);
    const listed = await list(request(token, "GET"));
    expect(listed.status).toBe(200);
    expect(await listed.json()).toMatchObject([
      { sanctionId: target.id, level: "ACCOUNT_LOCK", appealStatus: "PENDING" },
    ]);

    await expect(requireSession(db.prisma, request(token, "GET"), now)).rejects.toMatchObject({
      errorCode: "ACCOUNT_SUSPENDED",
    });
  });

  it("lists only sanctions owned by the current account", async () => {
    const owner = await factories.user();
    const other = await factories.user();
    const issuer = await factories.user({ systemRole: "ADMIN" });
    const own = await sanction(owner.id, issuer.id);
    await sanction(other.id, issuer.id);
    const token = await login(owner.id, owner.systemRole);

    const response = await list(request(token, "GET"));
    const rows = (await response.json()) as { sanctionId: string; reason: string }[];
    expect(rows.map((row) => row.sanctionId)).toEqual([own.id]);
    expect(JSON.stringify(rows)).not.toContain(other.id);
    expect(JSON.stringify(rows)).not.toContain(owner.id);
    expect(JSON.stringify(rows)).not.toContain(issuer.id);
  });
});
