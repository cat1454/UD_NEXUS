import { createHash } from "node:crypto";
import { Prisma, type AuditLog } from "./generated/prisma/client";

const GENESIS_HASH = "0".repeat(64);
const AUDIT_CHAIN_LOCK = "audit_logs_chain";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_VERIFY_BATCH_SIZE = 1000;

/** `audit_logs.correlation_id` is UUID; X-Correlation-Id may be any safe token, so keep only UUIDs. */
export function toAuditCorrelationId(value: string | null | undefined): string | null {
  return value !== null && value !== undefined && UUID_PATTERN.test(value) ? value : null;
}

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
  if (value === null || typeof value !== "object") {
    const json = JSON.stringify(value);
    if (json === undefined) throw new TypeError("Audit content must be JSON serializable");
    return json;
  }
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
  await appendAuditLog(tx, {
    ...input,
    targetType: "ORGANIZER_MEMBER",
    correlationId: toAuditCorrelationId(input.correlationId),
  });
}

export interface AuditLogInput {
  readonly actorId?: string | null;
  readonly actorRole?: string | null;
  readonly action: string;
  readonly targetType?: string | null;
  readonly targetId?: string | null;
  readonly reason?: string | null;
  readonly beforeData?: Prisma.InputJsonValue | null;
  readonly afterData?: Prisma.InputJsonValue | null;
  readonly ipAddress?: string | null;
  readonly correlationId?: string | null;
  readonly createdAt?: Date;
}

function jsonData(value: Prisma.InputJsonValue | null | undefined): Prisma.JsonValue {
  // Match JSON transport before hashing (omitted object keys, null array entries, toJSON).
  return value === null || value === undefined
    ? null
    : (JSON.parse(JSON.stringify(value)) as Prisma.JsonValue);
}

/** Call inside the business transaction at READ COMMITTED, before any audit insert.
 * Callers whitelist minimal IDs/statuses; never pass tokens, OTPs or full user records.
 * The lock is held until the caller commits/rolls back. Do not open a separate audit transaction.
 */
export async function appendAuditLog(
  tx: Prisma.TransactionClient,
  input: AuditLogInput,
): Promise<AuditLog> {
  // PostgreSQL rejects SAVEPOINT in autocommit. Do not inspect Prisma proxy keys:
  // this client version also exposes $transaction on interactive transaction clients.
  try {
    await tx.$executeRaw`SAVEPOINT ud_nexus_audit_append`;
    await tx.$executeRaw`RELEASE SAVEPOINT ud_nexus_audit_append`;
  } catch (cause) {
    throw new Error("Audit append requires an interactive transaction client", { cause });
  }
  const settings = await tx.$queryRaw<{ isolation: string }[]>`
    SELECT current_setting('transaction_isolation') AS isolation
  `;
  if (settings[0]?.isolation !== "read committed") {
    throw new Error("Audit append requires a READ COMMITTED transaction");
  }
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${AUDIT_CHAIN_LOCK}))`;
  const previous = await tx.auditLog.findFirst({
    orderBy: { id: "desc" },
    select: { rowHash: true },
  });
  const prevHash = previous?.rowHash ?? GENESIS_HASH;
  const sequence = await tx.$queryRaw<{ id: bigint }[]>`
    SELECT nextval(pg_get_serial_sequence(format('%I.audit_logs', current_schema()), 'id')) AS id
  `;
  const id = sequence[0]?.id;
  if (id === undefined) throw new Error("Audit log sequence unavailable");
  const content = {
    id,
    actorId: input.actorId?.toLowerCase() ?? null,
    actorRole: input.actorRole ?? null,
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId?.toLowerCase() ?? null,
    reason: input.reason ?? null,
    beforeData: jsonData(input.beforeData),
    afterData: jsonData(input.afterData),
    ipAddress:
      input.ipAddress === null || input.ipAddress === undefined
        ? null
        : (
            await tx.$queryRaw<{ ip: string }[]>`
      SELECT ${input.ipAddress}::inet::text AS ip
    `
          )[0]!.ip,
    correlationId: input.correlationId?.toLowerCase() ?? null,
    createdAt: input.createdAt ?? new Date(),
  };
  const rowHash = hashAuditRow(prevHash, canonicalAuditJson(content));
  return tx.auditLog.create({
    data: {
      ...content,
      beforeData: content.beforeData === null ? Prisma.DbNull : content.beforeData,
      afterData: content.afterData === null ? Prisma.DbNull : content.afterData,
      prevHash,
      rowHash,
    },
  });
}

export interface AuditLogRange {
  readonly from?: Date;
  readonly to?: Date;
}

export interface AuditLogIntegrity {
  readonly valid: boolean;
  readonly checkedCount: number;
  readonly firstBrokenId: string | null;
}

export interface VerifyAuditLogOptions {
  /** Rows per keyset batch; bounds memory for API-128 on large tables. */
  readonly batchSize?: number;
}

/** Inclusive timestamp range, traversed in chain (id) order with keyset batches, so memory
 * stays bounded. Each row's predecessor is looked up BEFORE range filtering (previous id in
 * the whole table), so the first selected row and non-monotonic timestamps keep their real
 * predecessor. Helper writers take ids after the chain lock, so id order equals commit
 * order: rows appended during traversal only extend the tail and never change checked
 * links. This proves the selected rows/links, not the unselected prefix or a removed tail.
 */
export async function verifyAuditLogIntegrity(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  range: AuditLogRange = {},
  options: VerifyAuditLogOptions = {},
): Promise<AuditLogIntegrity> {
  for (const date of [range.from, range.to]) {
    if (date !== undefined && !Number.isFinite(date.getTime()))
      throw new Error("Invalid audit range");
  }
  if (range.from && range.to && range.from > range.to) throw new Error("Invalid audit range");
  const batchSize = options.batchSize ?? DEFAULT_VERIFY_BATCH_SIZE;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) {
    throw new Error("Invalid audit verify batch size");
  }
  const from = range.from ?? null;
  const to = range.to ?? null;
  let afterId = 0n;
  let checkedCount = 0;
  for (;;) {
    const rows = await db.$queryRaw<
      (AuditLog & { expectedPrevHash: string; preciseTimestamp: boolean })[]
    >`
      SELECT c.id, c.actor_id AS "actorId", c.actor_role AS "actorRole", c.action,
        c.target_type AS "targetType", c.target_id AS "targetId", c.reason,
        c.before_data AS "beforeData", c.after_data AS "afterData",
        c.ip_address::text AS "ipAddress", c.correlation_id AS "correlationId",
        c.created_at AS "createdAt", c.prev_hash AS "prevHash", c.row_hash AS "rowHash",
        COALESCE(
          (SELECT p.row_hash FROM audit_logs p WHERE p.id < c.id ORDER BY p.id DESC LIMIT 1),
          ${GENESIS_HASH}
        ) AS "expectedPrevHash",
        c.created_at = date_trunc('milliseconds', c.created_at) AS "preciseTimestamp"
      FROM audit_logs c
      WHERE c.id > ${afterId}
        AND (${from}::timestamptz IS NULL OR c.created_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR c.created_at <= ${to}::timestamptz)
      ORDER BY c.id
      LIMIT ${batchSize}
    `;
    for (const row of rows) {
      checkedCount++;
      const { prevHash, rowHash, expectedPrevHash, preciseTimestamp, ...content } = row;
      if (
        !preciseTimestamp ||
        prevHash !== expectedPrevHash ||
        rowHash !== hashAuditRow(prevHash, canonicalAuditJson(content))
      ) {
        return { valid: false, checkedCount, firstBrokenId: row.id.toString() };
      }
    }
    const last = rows[rows.length - 1];
    if (last === undefined || rows.length < batchSize) break;
    afterId = last.id;
  }
  return { valid: true, checkedCount, firstBrokenId: null };
}
