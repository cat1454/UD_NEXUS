import { appendAuditLog, toAuditCorrelationId, type Prisma } from "@ud-nexus/db";

export interface AdminUnitAction {
  readonly actor: { readonly id: string; readonly systemRole: string };
  readonly correlationId: string;
  readonly now: Date;
}

export interface UnitAuditEntry {
  readonly action: string;
  readonly unitId: string;
  readonly reason?: string;
  readonly beforeData?: Prisma.InputJsonObject;
  readonly afterData: Prisma.InputJsonObject;
}

/** Không ghi email vào nhật ký: nhật ký không xóa được khi người đó yêu cầu xóa dữ liệu. */
export function recordUnitAudit(
  tx: Prisma.TransactionClient,
  { actor, correlationId, now }: AdminUnitAction,
  { unitId, ...entry }: UnitAuditEntry,
) {
  return appendAuditLog(tx, {
    ...entry,
    actorId: actor.id,
    actorRole: actor.systemRole,
    targetType: "ORGANIZER_UNIT",
    targetId: unitId,
    correlationId: toAuditCorrelationId(correlationId),
    createdAt: now,
  });
}
