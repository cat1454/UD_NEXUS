// Mức trần ghi chung nằm trong guard (T-502): đếm trên PostgreSQL và Redis thật, chỉ tính request ghi đã qua CSRF.
import { RATE_LIMIT_RULES } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { requireSession } from "./guard";
import { CSRF_HEADER, createSession, deriveCsrfToken } from "./session";
import { TEST_NOW, TEST_ORIGIN } from "./testing/deps";

let db: TestDatabase;
let prisma: PrismaClient;

beforeAll(async () => {
  db = await createTestDatabase("it_t502");
  prisma = db.prisma;
});

afterAll(async () => {
  await db?.drop();
});

async function signIn(name: string) {
  const user = await prisma.user.create({
    data: {
      email: `${name}@vku.udn.vn`,
      fullName: "Sinh viên",
      authProvider: "GOOGLE",
      providerSubject: `write-limit-${name}`,
      verificationStatus: "DOMAIN_VERIFIED",
    },
  });
  const { token } = await createSession(prisma, {
    userId: user.id,
    systemRole: "STUDENT",
    userAgent: "vitest",
    now: TEST_NOW,
  });
  const send = (method: string, csrf = deriveCsrfToken(token)) =>
    requireSession(
      prisma,
      new Request(TEST_ORIGIN, {
        method,
        headers: { cookie: `ud_session=${token}`, [CSRF_HEADER]: csrf },
      }),
      TEST_NOW,
    );
  return send;
}

describe("mức trần ghi chung của tài khoản", () => {
  it("quá 300 request ghi một phút thì 429; đọc và tài khoản khác vẫn chạy", async () => {
    const send = await signIn("a");
    const other = await signIn("b");
    // Sai CSRF bị từ chối trước nên không trừ vào hạn mức.
    await expect(send("POST", "sai")).rejects.toMatchObject({ errorCode: "CSRF_INVALID" });

    const { limit } = RATE_LIMIT_RULES.accountWrite;
    const BATCH = 50;
    for (let sent = 0; sent < limit; sent += BATCH) {
      await Promise.all(Array.from({ length: BATCH }, () => send("POST")));
    }

    await expect(send("PATCH")).rejects.toMatchObject({ errorCode: "RATE_LIMITED" });
    await expect(send("GET")).resolves.toBeDefined();
    await expect(other("POST")).resolves.toBeDefined();
  });
});
