import { randomUUID } from "node:crypto";
import type { PrismaClient, OutboxEventModel as OutboxEvent } from "@ud-nexus/db";
import { z } from "zod";
import { defineJob } from "../job-registry";

// Delivery is at least once. Consumers must deduplicate effects using event.idempotencyKey.
export type Consumer = (event: Readonly<OutboxEvent>) => Promise<void>;
export function outboxPoll(
  db: PrismaClient,
  handlers: ReadonlyMap<string, Consumer>,
  clock = () => new Date(),
) {
  const types = [...handlers.keys()];
  async function run() {
    if (!types.length) return 0;
    let count = 0;
    for (; count < 25; count++) {
      const token = randomUUID();
      const event = await db.$transaction(async (tx) => {
        const now = clock();
        const eligible = {
          eventType: { in: types },
          OR: [
            { status: "PENDING", availableAt: { lte: now } },
            { status: "PROCESSING", lockedAt: { lt: new Date(now.getTime() - 300000) } },
          ],
        };
        const row = await tx.outboxEvent.findFirst({
          where: eligible,
          orderBy: [{ availableAt: "asc" }, { id: "asc" }],
          select: { id: true, attempts: true },
        });
        if (!row) return null;
        const where = { ...eligible, id: row.id, attempts: row.attempts };
        if (row.attempts >= 10) {
          await tx.outboxEvent.updateMany({
            where,
            data: { status: "FAILED", lockedBy: null, lockedAt: null, lastError: "RETRY_LIMIT" },
          });
          return undefined;
        }
        const [claimed] = await tx.outboxEvent.updateManyAndReturn({
          where,
          data: {
            lockedBy: token,
            lockedAt: now,
            status: "PROCESSING",
            attempts: { increment: 1 },
          },
        });
        return claimed;
      });
      if (event === null) break;
      if (event === undefined) continue;
      const where = { id: event.id, status: "PROCESSING", lockedBy: token };
      const unlock = { lockedAt: null, lockedBy: null };
      try {
        const handle = handlers.get(event.eventType);
        if (!handle) throw new Error("Missing handler");
        await handle(event);
      } catch (error) {
        const permanent = error instanceof z.ZodError;
        await db.outboxEvent.updateMany({
          where,
          data: {
            ...unlock,
            status: permanent || event.attempts >= 10 ? "FAILED" : "PENDING",
            availableAt: new Date(clock().getTime() + 1000 * 2 ** (event.attempts - 1)),
            lastError: permanent ? "INVALID_PAYLOAD" : "DELIVERY_FAILED",
          },
        });
        continue;
      }
      await db.outboxEvent.updateMany({
        where,
        data: { ...unlock, status: "DONE", processedAt: clock(), lastError: null },
      });
    }
    return count;
  }
  const job = defineJob({
    name: "outbox-poll",
    schema: z.strictObject({}),
    async handle() {
      await run();
    },
  });
  return { job, run };
}
