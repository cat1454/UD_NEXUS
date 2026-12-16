import { createHash } from "node:crypto";
import type { Prisma } from "./generated/prisma/client";

const GENESIS_HASH = "0".repeat(64);
const AUDIT_CHAIN_LOCK = "audit_logs_chain";

export interface OrganizerMemberAuditInput {
  readonly actorId: string;
  readonly actorRole: "LEAD";
  readonly action: "ORGANIZER_MEMBER_ROLE_CHANGED" | "ORGANIZER_MEMBER_REVOKED";
  readonly targetId: string;
  readonly correlationId: string;
  readonly beforeData: Prisma.InputJsonValue;
  readonly afterData: Prisma.InputJsonValue;
  readonly createdAt: Date;
}

export function hashAuditRow(prevHash: string, content: string): string {
  return createHash("sha256").update(prevHash, "utf8").update(content, "utf8").digest("hex");
}

export function canonicalAuditJson(value: unknown): string {
  if (typeof value === "bigint") return JSON.stringify(value.toString());
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalAuditJson).join(",")}]`;
  const entries = Object.entries(value).sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  return `{${entries.map(([key, child]) => `${JSON.stringify(key)}:${canonicalAuditJson(child)}`).join(",")}}`;
}

export async function appendOrganizerMemberAudit(
  tx: Prisma.TransactionClient,
  input: OrganizerMemberAuditInput,
): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${AUDIT_CHAIN_LOCK}))`;
  const previous = await tx.auditLog.findFirst({
    orderBy: { id: "desc" },
    select: { rowHash: true },
  });
  const prevHash = previous?.rowHash ?? GENESIS_HASH;
  const sequence = await tx.$queryRaw<{ id: bigint }[]>`
    SELECT nextval(pg_get_serial_sequence(current_schema() || '.audit_logs', 'id')) AS id
  `;
  const id = sequence[0]?.id;
  if (id === undefined) throw new Error("Audit log sequence unavailable");
  const content = {
    id,
    actorId: input.actorId.toLowerCase(),
    actorRole: input.actorRole,
    action: input.action,
    targetType: "ORGANIZER_MEMBER",
    targetId: input.targetId.toLowerCase(),
    reason: null,
    beforeData: input.beforeData,
    afterData: input.afterData,
    ipAddress: null,
    correlationId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      input.correlationId,
    )
      ? input.correlationId.toLowerCase()
      : null,
    createdAt: input.createdAt,
  };
  const rowHash = hashAuditRow(prevHash, canonicalAuditJson(content));
  await tx.auditLog.create({ data: { ...content, prevHash, rowHash } });
}
