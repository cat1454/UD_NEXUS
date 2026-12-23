import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { once } from "node:events";
import { createHash } from "node:crypto";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { createSmtpMailer } from "@ud-nexus/mailer";
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { outboxPoll } from "./poll";
import { createOrganizerInvitationConsumer } from "./send-organizer-invitation";

let db: IsolatedTestDatabase;
beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t025_mail");
});
afterAll(async () => db?.drop());

it.each(["ORGANIZER_MEMBER", "JUDGE"] as const)(
  "retries %s after SMTP 421 and delivers through Mailpit with a fresh token",
  async (kind) => {
    const smtpPort = Number(process.env.SMTP_PORT ?? 1025);
    const uiPort = Number(process.env.MAILPIT_UI_PORT ?? 8025);
    const mailpit = `http://127.0.0.1:${uiPort}/api/v1`;
    const invitationId = randomUUID();
    const email = `invite-${invitationId}@example.test`;
    const search = `${mailpit}/search?query=${encodeURIComponent("to:" + email)}`;
    const messages = async () => {
      const result = await fetch(search, { redirect: "error" });
      if (!result.ok) throw new Error("Mailpit search failed");
      return ((await result.json()) as { messages: { ID: string }[] }).messages;
    };
    expect((await messages()).length).toBe(0);

    const factories = createTestFactories(db.prisma);
    const unit = await factories.organizerUnit({ status: "APPROVED" });
    const competition =
      kind === "JUDGE"
        ? await factories.competition({ organizerUnitId: unit.id, createdById: unit.contactUserId })
        : null;
    const invitee = await factories.user({ email });
    const eventType = kind === "JUDGE" ? "SEND_JUDGE_INVITATION" : "SEND_ORGANIZER_INVITATION";
    const tokenHash = createHash("sha256").update(randomBytes(32)).digest("hex");
    const event = await db.prisma.$transaction(async (tx) => {
      await tx.invitation.create({
        data: {
          id: invitationId,
          kind,
          competitionId: competition?.id ?? null,
          organizerUnitId: kind === "ORGANIZER_MEMBER" ? unit.id : null,
          memberRole: kind === "ORGANIZER_MEMBER" ? "COLLABORATOR" : null,
          invitedById: unit.contactUserId,
          email,
          tokenHash,
        },
      });
      return tx.outboxEvent.create({
        data: {
          eventType,
          aggregateType: "INVITATION",
          aggregateId: invitationId,
          payload: { invitationId },
          idempotencyKey: `send-${kind === "JUDGE" ? "judge" : "organizer"}-invitation:${invitationId}`,
        },
      });
    });
    let time = event.availableAt;
    const clock = () => time;
    const logger = { info: vi.fn(), error: vi.fn() };
    const run = async (port: number) => {
      const mailer = createSmtpMailer({
        host: "127.0.0.1",
        port,
        secure: false,
        auth: undefined,
        dkim: undefined,
        from: "sender@example.test",
      });
      try {
        const consumer = createOrganizerInvitationConsumer({
          prisma: db.prisma,
          mailer,
          webOrigin: "https://nexus.example.test",
          now: clock,
        });
        return await outboxPoll(db.prisma, new Map([[eventType, consumer]]), {
          logger,
          clock,
        }).run();
      } finally {
        await mailer.close();
      }
    };
    const read = () => db.prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
    const server = createServer((socket) => socket.end("421 temporarily unavailable\r\n"));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing test SMTP port");
      expect(await run(address.port)).toBe(1);
    } finally {
      server.close();
    }
    const failed = await read();
    expect(failed).toMatchObject({ status: "PENDING", attempts: 1, lastError: "DELIVERY_FAILED" });
    expect(await run(smtpPort)).toBe(0);
    time = failed.availableAt;
    expect(await run(smtpPort)).toBe(1);
    const done = await read();
    expect(done).toMatchObject({ status: "DONE", attempts: 2, lastError: null });
    expect(await run(smtpPort)).toBe(0);
    await vi.waitFor(async () => expect((await messages()).length).toBe(1), { timeout: 5000 });
    const [message] = await messages();
    const response = await fetch(`${mailpit}/message/${message!.ID}`, { redirect: "error" });
    const mail = (await response.json()) as { Text: string; Subject: string };
    const match = mail.Text.match(/https:\/\/nexus\.example\.test\/invitations\/([A-Za-z0-9_-]+)/);
    expect(match).not.toBeNull();
    const token = match![1]!;
    expect(
      (await db.prisma.invitation.findUniqueOrThrow({ where: { id: invitationId } })).tokenHash,
    ).toBe(createHash("sha256").update(token).digest("hex"));
    const metadata = JSON.stringify([
      failed,
      done,
      logger.info.mock.calls,
      logger.error.mock.calls,
      mail.Subject,
    ]);
    // Gửi thư hai lượt nhưng chỉ có một thông báo, và không gửi thêm email.
    const notifications = await db.prisma.notification.findMany({ where: { userId: invitee.id } });
    expect(notifications).toMatchObject([
      { channel: "IN_APP", outboxEventId: event.id, linkPath: "/invitations" },
    ]);
    expect(JSON.stringify(notifications)).not.toContain(token);
    expect(metadata.includes(token)).toBe(false);
    expect(metadata.includes(email)).toBe(false);
  },
);
