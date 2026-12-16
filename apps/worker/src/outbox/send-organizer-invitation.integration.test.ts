import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { once } from "node:events";
import { deriveOrganizerInvitationToken, hashInvitationToken } from "@ud-nexus/core";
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

it("retries after SMTP 421 and delivers the original invitation through local Mailpit after key rotation", async () => {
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
  const key = randomBytes(32);
  const token = await deriveOrganizerInvitationToken({ invitationId, keyVersion: "old", key });
  const unit = await createTestFactories(db.prisma).organizerUnit({ status: "APPROVED" });
  const eventType = "SEND_ORGANIZER_INVITATION";
  const tokenHash = await hashInvitationToken(token);
  const event = await db.prisma.$transaction(async (tx) => {
    await tx.invitation.create({
      data: {
        id: invitationId,
        kind: "ORGANIZER_MEMBER",
        organizerUnitId: unit.id,
        memberRole: "COLLABORATOR",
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
        payload: { invitationId, keyVersion: "old" },
        idempotencyKey: `send-organizer-invitation:${invitationId}`,
      },
    });
  });
  let time = event.availableAt;
  const clock = () => time;
  const logger = { info: vi.fn(), error: vi.fn() };
  const keyring = {
    activeVersion: "new",
    keys: new Map([
      ["old", key],
      ["new", randomBytes(32)],
    ]),
  };
  const run = async (port: number) => {
    const mailer = createSmtpMailer({
      host: "127.0.0.1",
      port,
      secure: false,
      auth: undefined,
      from: "sender@example.test",
    });
    try {
      const consumer = createOrganizerInvitationConsumer({
        prisma: db.prisma,
        mailer,
        keyring,
        webOrigin: "https://nexus.example.test",
        now: clock,
      });
      return await outboxPoll(db.prisma, new Map([[eventType, consumer]]), { logger, clock }).run();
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
  expect(mail.Text.includes(`https://nexus.example.test/invitations/accept?token=${token}`)).toBe(
    true,
  );
  const metadata = JSON.stringify([
    failed,
    done,
    logger.info.mock.calls,
    logger.error.mock.calls,
    mail.Subject,
  ]);
  expect(metadata.includes(token)).toBe(false);
  expect(metadata.includes(email)).toBe(false);
});
