import { randomUUID } from "node:crypto";
import { test as base, expect, type WebSocketRoute } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { createSession, SESSION_COOKIE } from "../lib/auth/session";

export { expect, randomUUID };
export const test = base.extend<{ studentId: string }>({
  studentId: async ({ page, baseURL }, runTest) => {
    const url = process.env.DATABASE_URL;
    if (!url || !baseURL || process.env.E2E_TEST_DB !== "1") throw new Error("Cần CSDL E2E riêng");
    const db = createPrismaClient(url);
    try {
      const factory = createTestFactories(db);
      const university = await factory.university();
      const user = await factory.user({
        systemRole: "STUDENT",
        verificationStatus: "DOMAIN_VERIFIED",
        universityId: university.id,
      });
      const session = await createSession(db, {
        userId: user.id,
        systemRole: "STUDENT",
        now: new Date(),
        userAgent: "Playwright",
      });
      await page
        .context()
        .addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);
      await runTest(user.id);
    } finally {
      await db.$disconnect();
    }
  },
});

// Mô phỏng bắt tay Engine.IO và xác nhận join của Socket.IO để chủ động thứ tự các sự kiện.
/** `refusal`: máy chủ từ chối bắt tay với mã này thay vì cho vào. */
export function mockJoin(ws: WebSocketRoute, namespace: string, refusal?: string) {
  ws.onMessage((data) => {
    const frame = String(data);
    if (frame.startsWith("40/" + namespace + ","))
      ws.send(
        refusal === undefined
          ? "40/" + namespace + "," + JSON.stringify({ sid: randomUUID() })
          : "44/" + namespace + "," + JSON.stringify({ message: refusal }),
      );
    const ack = /^42\/\w+,(\d+)\[/.exec(frame);
    if (ack) ws.send("43/" + namespace + "," + ack[1] + "[{}]");
  });
  ws.send(
    "0" +
      JSON.stringify({
        sid: randomUUID(),
        upgrades: [],
        pingInterval: 120000,
        pingTimeout: 60000,
        maxPayload: 1000000,
      }),
  );
  return (name: string, payload: object) =>
    ws.send("42/" + namespace + "," + JSON.stringify([name, payload]));
}
