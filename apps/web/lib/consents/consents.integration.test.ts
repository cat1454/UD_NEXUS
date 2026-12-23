// T-187: API-151, API-152 trên PostgreSQL thật.
import { CONSENT_POLICY_VERSION, type ConsentPurpose } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { grantConsents } from "@/lib/auth/consents";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { listMyConsentsEndpoint, withdrawConsentEndpoint } from "./endpoints";
import { createListMyConsentsHandler, createWithdrawConsentHandler } from "./handlers";

const START = new Date("2026-12-23T03:00:00Z");
const LATER = new Date("2026-12-23T04:00:00Z");
const URL_BASE = "http://localhost:3000/api/v1/me/consents";

let db: IsolatedTestDatabase;
let now = START;
const deps = { prisma: () => db.prisma, now: () => now };
const list = apiRoute(listMyConsentsEndpoint, createListMyConsentsHandler(deps));
const withdraw = apiRoute(withdrawConsentEndpoint, createWithdrawConsentHandler(deps));

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t187_consents");
});
beforeEach(async () => {
  await db.reset();
  now = START;
});
afterAll(async () => {
  await db?.drop();
});

async function actor() {
  const user = await createTestFactories(db.prisma).user();
  await db.prisma.consentRecord.deleteMany({ where: { userId: user.id } });
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest",
    now: START,
  });
  const cookie = `${SESSION_COOKIE}=${token}`;
  const csrf = { [CSRF_HEADER]: deriveCsrfToken(token) };
  return {
    userId: user.id,
    list: () => list(new Request(URL_BASE, { headers: { cookie } })),
    withdraw: (purpose: string, headers: Record<string, string> = csrf) =>
      withdraw(
        new Request(`${URL_BASE}/${purpose}`, {
          method: "DELETE",
          headers: { cookie, ...headers },
        }),
        { params: Promise.resolve({ purpose }) },
      ),
    grant: (...purposes: ConsentPurpose[]) => grantConsents(db.prisma, user.id, purposes, now),
  };
}

const errorCode = async (response: Response) =>
  ((await response.json()) as { errorCode: string }).errorCode;

describe("API-151", () => {
  it("trả đủ bản đang hiệu lực, bản đã rút và bản điều khoản cũ của riêng người gọi", async () => {
    const [me, other] = [await actor(), await actor()];
    await other.grant("CORE_PROCESSING", "CHAT_HISTORY");
    await db.prisma.consentRecord.create({
      data: {
        userId: me.userId,
        purpose: "STUDENT_CODE",
        policyVersion: "2025.01",
        grantedAt: new Date("2025-01-01T00:00:00Z"),
        withdrawnAt: START,
      },
    });
    await me.grant("CORE_PROCESSING");
    const response = await me.list();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual([
      {
        purpose: "CORE_PROCESSING",
        termsVersion: CONSENT_POLICY_VERSION,
        grantedAt: START.toISOString(),
        withdrawnAt: null,
      },
      {
        purpose: "STUDENT_CODE",
        termsVersion: "2025.01",
        grantedAt: "2025-01-01T00:00:00.000Z",
        withdrawnAt: START.toISOString(),
      },
    ]);
  });

  it("chưa đăng nhập nhận 401", async () => {
    expect((await list(new Request(URL_BASE))).status).toBe(401);
  });
});

describe("API-152", () => {
  it("chỉ rút đúng mục đích của người gọi; rút lần nữa nhận 404; đồng ý lại được", async () => {
    const [me, other] = [await actor(), await actor()];
    await me.grant("CORE_PROCESSING", "STUDENT_CODE", "CHAT_HISTORY");
    await other.grant("CORE_PROCESSING", "CHAT_HISTORY");
    now = LATER;
    expect((await me.withdraw("CHAT_HISTORY")).status).toBe(204);
    const withdrawn = await db.prisma.consentRecord.findMany({
      where: { withdrawnAt: { not: null } },
    });
    expect(withdrawn).toMatchObject([
      { userId: me.userId, purpose: "CHAT_HISTORY", withdrawnAt: LATER },
    ]);
    const again = await me.withdraw("CHAT_HISTORY");
    expect(again.status).toBe(404);

    await me.grant("CHAT_HISTORY");
    expect(await db.prisma.consentRecord.count({ where: { withdrawnAt: { not: null } } })).toBe(0);
  });

  it("không cho rút lẻ mục đích bắt buộc và hướng dẫn sang yêu cầu xóa tài khoản", async () => {
    const me = await actor();
    await me.grant("CORE_PROCESSING");
    const response = await me.withdraw("CORE_PROCESSING");
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      errorCode: "CONFLICT",
      hint: expect.stringContaining("xóa tài khoản") as string,
    });
    expect(await db.prisma.consentRecord.count({ where: { withdrawnAt: null } })).toBe(1);
  });

  it("mục đích lạ nhận 400, thiếu mã CSRF nhận 403", async () => {
    const me = await actor();
    await me.grant("CHAT_HISTORY");
    expect((await me.withdraw("MARKETING")).status).toBe(400);
    const noCsrf = await me.withdraw("CHAT_HISTORY", {});
    expect(noCsrf.status).toBe(403);
    expect(await errorCode(noCsrf)).toBe("CSRF_INVALID");
    expect(await db.prisma.consentRecord.count({ where: { withdrawnAt: null } })).toBe(1);
  });
});
