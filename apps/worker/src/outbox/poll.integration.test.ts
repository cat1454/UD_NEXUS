import { randomUUID } from "node:crypto";
import { SUBMISSION_FILE_CLEANUP } from "@ud-nexus/core";
import { enqueueEvent } from "@ud-nexus/db";
import { createObjectStorage } from "@ud-nexus/object-storage";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, beforeAll, it, expect, vi } from "vitest";
import { z } from "zod";
import type { Logger } from "../logger";
import { ReconciliationRequiredError, outboxPoll, type OutboxPollOptions } from "./poll";
import { createSubmissionFileCleanup } from "./submission-file";
let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase("it_t032");
});
afterAll(async () => {
  await db?.drop();
});
const silentLogger: Logger = { info: () => {}, error: () => {} };
function setup(options: Partial<OutboxPollOptions> = {}) {
  const data = {
    aggregateType: "test",
    aggregateId: randomUUID(),
    eventType: randomUUID(),
    payload: {},
    idempotencyKey: randomUUID(),
    correlationId: randomUUID(),
  };
  const send = vi.fn(async () => {});
  const { run } = outboxPoll(db.prisma, new Map([[data.eventType, send]]), {
    logger: silentLogger,
    ...options,
  });
  const add = () => db.prisma.$transaction((tx) => enqueueEvent(tx, data));
  const where = { idempotencyKey: data.idempotencyKey };
  const read = () => db.prisma.outboxEvent.findUnique({ where });
  return { data, send, run, add, read, where };
}
it("recovers only after five minutes and does not exceed the last attempt", async () => {
  let ms = Date.now();
  const { add, where, run, send, read } = setup({ clock: () => new Date(ms) });
  await add();
  await db.prisma.outboxEvent.update({
    where,
    data: { status: "PROCESSING", lockedAt: new Date(ms - 300000), attempts: 10 },
  });
  expect(await run()).toBe(0);
  ms++;
  await run();
  expect(await read()).toMatchObject({ status: "FAILED", attempts: 10, lockedAt: null });
  expect(send).not.toHaveBeenCalled();
});
it("leaves unregistered events pending and delivers exactly at availableAt", async () => {
  let ms = Date.now();
  const { add, where, run, send, read } = setup({ clock: () => new Date(ms) });
  await add();
  await db.prisma.outboxEvent.update({ where, data: { availableAt: new Date(ms + 1) } });
  expect(await run()).toBe(0);
  ms++;
  expect(await outboxPoll(db.prisma, new Map(), { logger: silentLogger }).run()).toBe(0);
  expect(await read()).toMatchObject({ status: "PENDING", attempts: 0 });
  await run();
  expect(send).toHaveBeenCalledTimes(1);
});
it.skipIf(!process.env.T083_TEST_S3_ENDPOINT)(
  "retries interrupted submission file cleanup against MinIO",
  async () => {
    const store = createObjectStorage({
      ...process.env,
      S3_ENDPOINT: process.env.T083_TEST_S3_ENDPOINT,
    });
    const storageKey = "submissions/" + randomUUID();
    const now = Date.now();
    let clock = new Date(now);
    const worker = outboxPoll(
      db.prisma,
      new Map([[SUBMISSION_FILE_CLEANUP, createSubmissionFileCleanup(db.prisma, () => store)]]),
      { logger: silentLogger, clock: () => clock },
    );
    try {
      await store.put(storageKey, Buffer.from("%PDF-1.7\n"), "application/pdf");
      const event = await db.prisma.outboxEvent.create({
        data: {
          aggregateId: randomUUID(),
          aggregateType: "submission",
          eventType: SUBMISSION_FILE_CLEANUP,
          idempotencyKey: "submission-file:upload:" + storageKey,
          payload: { storageKey },
          status: "PROCESSING",
          lockedAt: clock,
          lockedBy: "stopped-worker",
        },
      });
      expect(await worker.run()).toBe(0);
      const existing = await store.get(storageKey);
      await existing.cancel();
      clock = new Date(now + 5 * 60_000 + 1);
      expect(await worker.run()).toBe(1);
      await expect(store.get(storageKey)).rejects.toMatchObject({ status: 404 });
      expect(await db.prisma.outboxEvent.findUnique({ where: { id: event.id } })).toMatchObject({
        status: "DONE",
        attempts: 1,
      });
      expect(await worker.run()).toBe(0);
    } finally {
      await store.delete(storageKey);
    }
  },
);

it("rollback never dispatches", async () => {
  const { data, send, run, read } = setup();
  await expect(
    db.prisma.$transaction(async (tx) => {
      await enqueueEvent(tx, data);
      throw new Error("rollback");
    }),
  ).rejects.toThrow("rollback");
  await run();
  expect(send).not.toHaveBeenCalled();
  expect(await read()).toBeNull();
});
it("concurrent inserts and pollers dispatch once", async () => {
  const { add, run, read, send } = setup();
  await Promise.all([add(), add()]);
  await Promise.all([run(), run()]);
  await add();
  await run();
  expect(send).toHaveBeenCalledTimes(1);
  expect(await read()).toMatchObject({ status: "DONE", attempts: 1 });
});
it("backs off, reclaims stale locks and stops at ten", async () => {
  const { add, run, read, send, where } = setup();
  await add();
  send.mockRejectedValue(new Error("private"));
  await db.prisma.outboxEvent.update({
    where,
    data: { attempts: 8, status: "PROCESSING", lockedAt: new Date() },
  });
  expect(await run()).toBe(0);
  await db.prisma.outboxEvent.update({ where, data: { lockedAt: new Date(0) } });
  await run();
  expect(await read()).toMatchObject({
    attempts: 9,
    status: "PENDING",
    lastError: "DELIVERY_FAILED",
  });
  expect(await run()).toBe(0);
  await db.prisma.outboxEvent.update({ where, data: { availableAt: new Date(0) } });
  await run();
  expect(await read()).toMatchObject({ attempts: 10, status: "FAILED" });
});
it("holds an unrecorded delivery for reconciliation instead of replaying it", async () => {
  const { add, run, send, read } = setup();
  await add();
  send.mockRejectedValueOnce(new ReconciliationRequiredError());
  await run();
  await run();
  expect(await read()).toMatchObject({
    status: "FAILED",
    lastError: "RECONCILIATION_REQUIRED",
    attempts: 1,
    lockedAt: null,
  });
  expect(send).toHaveBeenCalledTimes(1);
});
it("invalid payload fails immediately", async () => {
  const { add, run, send, read } = setup();
  await add();
  send.mockImplementation(async () => {
    await z.string().parseAsync(null);
  });
  await run();
  expect(await read()).toMatchObject({ status: "FAILED", lastError: "INVALID_PAYLOAD" });
});
it("an old owner cannot mark another claim done", async () => {
  const { add, run, send, read, where } = setup();
  await add();
  send.mockImplementation(async () => {
    await db.prisma.outboxEvent.update({ where, data: { lockedBy: "new" } });
  });
  await run();
  expect(await read()).toMatchObject({ status: "PROCESSING", lockedBy: "new" });
});
it("renews the lease while the handler runs so another poller cannot claim it", async () => {
  let ms = Date.now();
  const { add, run, send, read } = setup({ clock: () => new Date(ms), renewEveryMs: 20 });
  await add();
  // The frozen clock must be past availableAt, which is set on insert.
  ms = Date.now() + 1000;
  let finish!: () => void;
  send.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
  const first = run();
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  ms += 300001;
  await vi.waitFor(async () => expect((await read())?.lockedAt).toEqual(new Date(ms)));
  expect(await run()).toBe(0);
  expect(send).toHaveBeenCalledTimes(1);
  finish();
  await first;
  expect(await read()).toMatchObject({ status: "DONE", attempts: 1, lockedAt: null });
});
it("never renews a lease taken over by another owner", async () => {
  const { add, run, send, read, where } = setup({ renewEveryMs: 10 });
  await add();
  const takenAt = new Date(Date.now() - 1000);
  send.mockImplementation(async () => {
    await db.prisma.outboxEvent.update({ where, data: { lockedBy: "new", lockedAt: takenAt } });
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  await run();
  expect(await read()).toMatchObject({ lockedBy: "new", lockedAt: takenAt });
});
it("keeps delivering and retries the renewal when the database rejects it", async () => {
  const error = vi.fn();
  const { data, add, read } = setup();
  await add();
  let failures = 0;
  const flaky = db.prisma.$extends({
    query: {
      outboxEvent: {
        updateMany({ args, query }) {
          const isRenewal = Object.keys(args.data).join() === "lockedAt";
          if (isRenewal && failures++ === 0) throw new Error("connection lost");
          return query(args);
        },
      },
    },
  }) as unknown as typeof db.prisma;
  const handle = async () => vi.waitFor(() => expect(failures).toBeGreaterThan(1));
  const logger = { info: () => {}, error };
  await outboxPoll(flaky, new Map([[data.eventType, handle]]), { logger, renewEveryMs: 10 }).run();
  expect(await read()).toMatchObject({ status: "DONE", attempts: 1 });
  expect(error).toHaveBeenCalledTimes(1);
});
it("logs failed events without payload or error details", async () => {
  const error = vi.fn();
  const { data, add, run, send, read, where } = setup({ logger: { info: () => {}, error } });
  await add();
  send.mockRejectedValue(new Error("private"));
  await run();
  expect(error).not.toHaveBeenCalled();
  await db.prisma.outboxEvent.update({
    where,
    data: { attempts: 9, availableAt: new Date(0) },
  });
  await run();
  const event = await read();
  expect(event).toMatchObject({ status: "FAILED", attempts: 10 });
  expect(error).toHaveBeenCalledTimes(1);
  const [message, , context] = error.mock.calls[0] as [string, unknown, unknown];
  for (const part of [data.eventType, "DELIVERY_FAILED"]) expect(message).toContain(part);
  // T-082: ID sự kiện chỉ đi qua refs (logger băm HMAC), correlationId nối với log HTTP đã ghi sự kiện.
  expect(message).not.toContain(event!.id);
  expect(context).toEqual({ correlationId: data.correlationId, refs: { outboxEvent: event!.id } });
  expect(JSON.stringify(error.mock.calls[0])).not.toContain("private");
});
it("logs events that ran out of attempts while locked", async () => {
  const error = vi.fn();
  const { add, run, where } = setup({ logger: { info: () => {}, error } });
  await add();
  await db.prisma.outboxEvent.update({
    where,
    data: { status: "PROCESSING", lockedAt: new Date(0), attempts: 10 },
  });
  await run();
  expect(error).toHaveBeenCalledTimes(1);
  expect(String(error.mock.calls[0])).toContain("RETRY_LIMIT");
  expect(error.mock.calls[0]?.[2]).toMatchObject({ correlationId: expect.any(String) as string });
});
