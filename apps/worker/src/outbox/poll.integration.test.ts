import { randomUUID } from "node:crypto";
import { enqueueEvent } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, beforeAll, it, expect, vi } from "vitest";
import { z } from "zod";
import { outboxPoll } from "./poll";
let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase("it_t032");
});
afterAll(async () => {
  await db?.drop();
});
function setup(clock?: () => Date) {
  const data = {
    aggregateType: "test",
    aggregateId: randomUUID(),
    eventType: randomUUID(),
    payload: {},
    idempotencyKey: randomUUID(),
  };
  const send = vi.fn(async () => {});
  const { run } = outboxPoll(db.prisma, new Map([[data.eventType, send]]), clock);
  const add = () => db.prisma.$transaction((tx) => enqueueEvent(tx, data));
  const where = { idempotencyKey: data.idempotencyKey };
  const read = () => db.prisma.outboxEvent.findUnique({ where });
  return { data, send, run, add, read, where };
}
it("recovers only after five minutes and does not exceed the last attempt", async () => {
  let ms = Date.now();
  const { add, where, run, send, read } = setup(() => new Date(ms));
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
  const { add, where, run, send, read } = setup(() => new Date(ms));
  await add();
  await db.prisma.outboxEvent.update({ where, data: { availableAt: new Date(ms + 1) } });
  expect(await run()).toBe(0);
  ms++;
  expect(await outboxPoll(db.prisma, new Map()).run()).toBe(0);
  expect(await read()).toMatchObject({ status: "PENDING", attempts: 0 });
  await run();
  expect(send).toHaveBeenCalledTimes(1);
});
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
