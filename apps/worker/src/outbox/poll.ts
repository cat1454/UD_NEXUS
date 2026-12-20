import { randomUUID } from "node:crypto";
import type { PrismaClient, OutboxEventModel as OutboxEvent } from "@ud-nexus/db";
import { z } from "zod";
import { defineJob } from "../job-registry";
import type { Logger } from "../logger";

const BATCH_SIZE = 25;
const MAX_ATTEMPTS = 10;
const LEASE_MS = 5 * 60_000;
// Several renewals fit in one lease, so a single failed renewal does not lose it.
const RENEW_EVERY_MS = LEASE_MS / 5;

// Delivery is at least once. Consumers must deduplicate effects using event.idempotencyKey, and must
// time out their own calls: the lease is renewed for as long as the handler runs.
export type Consumer = (event: Readonly<OutboxEvent>) => Promise<void>;

/** A side effect succeeded but its receipt could not be persisted. Do not replay automatically. */
export class ReconciliationRequiredError extends Error {}

export interface OutboxPollOptions {
  readonly logger: Logger;
  readonly clock?: () => Date;
  readonly renewEveryMs?: number;
  readonly batchSize?: number;
}

export function outboxPoll(
  db: PrismaClient,
  handlers: ReadonlyMap<string, Consumer>,
  {
    logger,
    clock = () => new Date(),
    renewEveryMs = RENEW_EVERY_MS,
    batchSize = BATCH_SIZE,
  }: OutboxPollOptions,
) {
  const types = [...handlers.keys()];

  // Payload and error text may hold personal data, so only identifiers and the reason are logged.
  function logFailed(
    event: Pick<OutboxEvent, "id" | "eventType" | "attempts" | "correlationId">,
    reason: string,
  ) {
    logger.error(
      `[worker] Outbox event (${event.eventType}) FAILED after ${event.attempts} attempts: ${reason}`,
      undefined,
      { correlationId: event.correlationId ?? undefined, refs: { outboxEvent: event.id } },
    );
  }

  /** Returns null when nothing is due, undefined when the due event was closed or taken. */
  async function claim(token: string): Promise<OutboxEvent | null | undefined> {
    const { exhausted, event } = await db.$transaction(async (tx) => {
      const now = clock();
      const eligible = {
        eventType: { in: types },
        OR: [
          { status: "PENDING", availableAt: { lte: now } },
          { status: "PROCESSING", lockedAt: { lt: new Date(now.getTime() - LEASE_MS) } },
        ],
      };
      const row = await tx.outboxEvent.findFirst({
        where: eligible,
        orderBy: [{ availableAt: "asc" }, { id: "asc" }],
        select: { id: true, eventType: true, attempts: true, correlationId: true },
      });
      if (!row) return { event: null };
      const where = { ...eligible, id: row.id, attempts: row.attempts };
      if (row.attempts >= MAX_ATTEMPTS) {
        const { count } = await tx.outboxEvent.updateMany({
          where,
          data: { status: "FAILED", lockedBy: null, lockedAt: null, lastError: "RETRY_LIMIT" },
        });
        return { exhausted: count > 0 ? row : undefined };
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
      return { event: claimed };
    });
    if (exhausted) logFailed(exhausted, "RETRY_LIMIT");
    return event;
  }

  /** Extends the lease while the handler runs. The token check leaves a lease taken over alone. */
  function keepLease(id: string, token: string, correlationId: string | null): () => Promise<void> {
    let renewal = Promise.resolve();
    let isRenewing = false;
    const renew = async () => {
      isRenewing = true;
      try {
        await db.outboxEvent.updateMany({
          where: { id, status: "PROCESSING", lockedBy: token },
          data: { lockedAt: clock() },
        });
      } catch (error) {
        logger.error("[worker] Could not renew the lease of an Outbox event", error, {
          correlationId: correlationId ?? undefined,
          refs: { outboxEvent: id },
        });
      } finally {
        isRenewing = false;
      }
    };
    const timer = setInterval(() => {
      if (!isRenewing) renewal = renew();
    }, renewEveryMs);
    return () => {
      clearInterval(timer);
      return renewal;
    };
  }

  async function deliver(event: OutboxEvent, token: string): Promise<void> {
    const where = { id: event.id, status: "PROCESSING", lockedBy: token };
    const unlock = { lockedAt: null, lockedBy: null };
    const stopRenewing = keepLease(event.id, token, event.correlationId);
    const context = {
      correlationId: event.correlationId ?? undefined,
      refs: { outboxEvent: event.id },
    };
    try {
      const handle = handlers.get(event.eventType);
      if (!handle) throw new Error("Missing handler");
      await handle(event);
    } catch (error) {
      await stopRenewing();
      const reconcile = error instanceof ReconciliationRequiredError;
      const invalid = error instanceof z.ZodError;
      const isFailed = reconcile || invalid || event.attempts >= MAX_ATTEMPTS;
      const lastError = reconcile
        ? "RECONCILIATION_REQUIRED"
        : invalid
          ? "INVALID_PAYLOAD"
          : "DELIVERY_FAILED";
      const { count } = await db.outboxEvent.updateMany({
        where,
        data: {
          ...unlock,
          status: isFailed ? "FAILED" : "PENDING",
          availableAt: new Date(clock().getTime() + 1000 * 2 ** (event.attempts - 1)),
          lastError,
        },
      });
      if (count > 0) {
        if (isFailed) logFailed(event, lastError);
        else {
          const msg = `[worker] Outbox event (${event.eventType}) retry ${event.attempts}/${MAX_ATTEMPTS}: ${lastError}`;
          if (logger.warn) logger.warn(msg, context);
          else logger.info(msg, context);
        }
      }
      return;
    }
    await stopRenewing();
    const { count } = await db.outboxEvent.updateMany({
      where,
      data: { ...unlock, status: "DONE", processedAt: clock(), lastError: null },
    });
    if (count > 0) {
      logger.info(`[worker] Outbox event (${event.eventType}) DONE`, context);
    }
  }

  async function run() {
    if (!types.length) return 0;
    let count = 0;
    for (; count < batchSize; count++) {
      const token = randomUUID();
      const event = await claim(token);
      if (event === null) break;
      if (event !== undefined) await deliver(event, token);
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
