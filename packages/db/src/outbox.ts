import type { Prisma } from "./generated/prisma/client";

export type NewEvent = Pick<
  Prisma.OutboxEventCreateInput,
  | "aggregateType"
  | "aggregateId"
  | "eventType"
  | "payload"
  | "idempotencyKey"
  | "correlationId"
  | "availableAt"
>;

// Only available inside the business transaction. A duplicate is never re-armed.
export async function enqueueEvent(tx: Prisma.TransactionClient, data: NewEvent) {
  return tx.outboxEvent.upsert({
    where: { idempotencyKey: data.idempotencyKey },
    create: data,
    update: { idempotencyKey: data.idempotencyKey },
    select: { id: true },
  });
}
