// Đăng nhập giả lập (T-014) trên PostgreSQL thật: tạo phiên cho tài khoản mẫu như luồng OIDC, tài khoản
// bị khóa chỉ nhận phiên hạn chế và các API khác trả 403 ACCOUNT_SUSPENDED.
import { CONSENT_POLICY_VERSION, type ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";

import { createDevLoginHandler, createListDevAccountsHandler } from "./dev-login";
import {
  createConsentsEndpoint,
  devLoginEndpoint,
  getSessionEndpoint,
  listDevAccountsEndpoint,
} from "./endpoints";
import { createConsentsHandler, createGetSessionHandler } from "./handlers";
import { hashToken } from "./session";
import { TEST_NOW, TEST_ORIGIN, testDeps } from "./testing/deps";

let db: TestDatabase;
let prisma: PrismaClient;

interface SeedUser {
  readonly key: string;
  readonly systemRole: "STUDENT" | "STAFF" | "ADMIN";
  readonly accountStatus?: "ACTIVE" | "SUSPENDED";
  readonly hasConsent?: boolean;
}

const SEED_USERS: readonly SeedUser[] = [
  { key: "admin", systemRole: "ADMIN", hasConsent: true },
  { key: "sv-vku", systemRole: "STUDENT", hasConsent: true },
  { key: "sv-moi", systemRole: "STUDENT" },
  { key: "sv-bi-khoa", systemRole: "STUDENT", accountStatus: "SUSPENDED", hasConsent: true },
];

beforeAll(async () => {
  db = await createTestDatabase("it_t014");
  prisma = db.prisma;
  for (const seed of SEED_USERS) {
    const user = await prisma.user.create({
      data: {
        email: `seed.${seed.key}@example.com`,
        fullName: `Mẫu ${seed.key}`,
        authProvider: "GOOGLE",
        providerSubject: `seed:${seed.key}`,
        systemRole: seed.systemRole,
        verificationStatus: "UNVERIFIED",
        accountStatus: seed.accountStatus ?? "ACTIVE",
      },
    });
    if (seed.hasConsent === true) {
      await prisma.consentRecord.create({
        data: {
          userId: user.id,
          purpose: "CORE_PROCESSING",
          policyVersion: CONSENT_POLICY_VERSION,
          grantedAt: TEST_NOW,
        },
      });
    }
  }
  // Tài khoản Google thật không được lộ ra hay đăng nhập hộ qua đăng nhập giả lập.
  await prisma.user.create({
    data: {
      email: "that@gmail.com",
      fullName: "Người dùng thật",
      authProvider: "GOOGLE",
      providerSubject: "google-123",
      verificationStatus: "UNVERIFIED",
    },
  });
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

const deps = () => testDeps({ prisma: () => prisma });

function devLogin(body: unknown, headers: Record<string, string> = {}) {
  return apiRoute(
    devLoginEndpoint,
    createDevLoginHandler(deps()),
  )(
    new Request(`${TEST_ORIGIN}/api/v1/auth/dev-login`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: TEST_ORIGIN, ...headers },
      body: JSON.stringify(body),
    }),
  );
}

function sessionTokenOf(response: Response): string {
  const cookie = response.headers.getSetCookie().find((c) => c.startsWith("ud_session="));
  if (cookie === undefined) throw new Error("Không có cookie ud_session");
  return cookie.slice("ud_session=".length, cookie.indexOf(";"));
}

async function errorCode(response: Response) {
  return ((await response.json()) as ErrorBody).errorCode;
}

describe("GET /api/v1/auth/dev-login", () => {
  it("chỉ liệt kê tài khoản mẫu seed:<khóa>, không lộ tài khoản Google thật", async () => {
    const response = await apiRoute(
      listDevAccountsEndpoint,
      createListDevAccountsHandler(deps()),
    )(new Request(`${TEST_ORIGIN}/api/v1/auth/dev-login`));
    const { accounts } = (await response.json()) as { accounts: { account: string }[] };

    expect(response.status).toBe(200);
    expect(accounts.map((a) => a.account)).toEqual(["admin", "sv-bi-khoa", "sv-moi", "sv-vku"]);
  });
});

describe("POST /api/v1/auth/dev-login", () => {
  it("tạo phiên như đăng nhập Google: cookie HttpOnly, phiên Admin 30 phút nhàn rỗi, API-04 đọc được", async () => {
    const response = await devLogin({ account: "admin", returnTo: "/admin" });
    const token = sessionTokenOf(response);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      systemRole: "ADMIN",
      sessionScope: "FULL",
      consentRequired: false,
      redirectTo: "/admin",
    });
    expect(response.headers.getSetCookie().join()).toContain("HttpOnly");
    const stored = await prisma.authSession.findUniqueOrThrow({
      where: { tokenHash: hashToken(token) },
    });
    expect(stored.idleTimeoutMinutes).toBe(30);

    const me = await apiRoute(
      getSessionEndpoint,
      createGetSessionHandler(deps()),
    )(
      new Request(`${TEST_ORIGIN}/api/v1/auth/session`, {
        headers: { cookie: `ud_session=${token}` },
      }),
    );
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ user: { email: "seed.admin@example.com" } });
  });

  it("chưa đồng ý điều khoản thì chuyển tới màn hình chấp thuận kèm returnTo", async () => {
    const response = await devLogin({ account: "sv-moi", returnTo: "/teams" });

    expect(await response.json()).toMatchObject({
      consentRequired: true,
      redirectTo: "/login?step=consent&returnTo=%2Fteams",
    });
  });

  it("returnTo trỏ ra ngoài bị thay bằng /feed với sinh viên", async () => {
    const response = await devLogin({ account: "sv-vku", returnTo: "//evil.example.com" });

    expect(await response.json()).toMatchObject({ redirectTo: "/feed" });
  });

  it("tài khoản bị khóa nhận phiên hạn chế, gọi API-03 thì 403 ACCOUNT_SUSPENDED", async () => {
    const response = await devLogin({ account: "sv-bi-khoa" });
    const token = sessionTokenOf(response);

    expect(await response.json()).toMatchObject({
      accountStatus: "SUSPENDED",
      sessionScope: "SUSPENDED_APPEAL_ONLY",
      consentRequired: false,
    });

    const me = await apiRoute(
      getSessionEndpoint,
      createGetSessionHandler(deps()),
    )(
      new Request(`${TEST_ORIGIN}/api/v1/auth/session`, {
        headers: { cookie: `ud_session=${token}` },
      }),
    );
    const { csrfToken } = (await me.json()) as { csrfToken: string };
    const consent = await apiRoute(
      createConsentsEndpoint,
      createConsentsHandler(deps()),
    )(
      new Request(`${TEST_ORIGIN}/api/v1/auth/consents`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: `ud_session=${token}`,
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          purposes: ["CORE_PROCESSING"],
          termsVersion: CONSENT_POLICY_VERSION,
        }),
      }),
    );
    expect(consent.status).toBe(403);
    expect(await errorCode(consent)).toBe("ACCOUNT_SUSPENDED");
  });

  it("tài khoản mẫu không có trả 404 kèm hướng dẫn seed, không tạo phiên", async () => {
    const before = await prisma.authSession.count();
    const response = await devLogin({ account: "khong-co" });

    expect(response.status).toBe(404);
    expect(((await response.json()) as ErrorBody).hint).toContain("db:seed");
    expect(await prisma.authSession.count()).toBe(before);
  });

  it("không đăng nhập hộ được tài khoản Google thật (chỉ tra seed:<khóa>)", async () => {
    const response = await devLogin({ account: "google-123" });

    expect(response.status).toBe(404);
  });
});
