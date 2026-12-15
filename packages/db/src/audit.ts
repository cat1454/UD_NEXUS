import { createHash } from "node:crypto";

import type { Prisma } from "./generated/prisma/client";

/** Khóa advisory tuần tự hóa việc nối chuỗi băm (D06): hai giao dịch không cùng đọc một `row_hash` cuối. */
const AUDIT_CHAIN_LOCK = "audit_logs_chain";
const GENESIS_HASH = "0".repeat(64);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `audit_logs.correlation_id` là UUID còn X-Correlation-Id hợp lệ có thể là chuỗi khác: không phải UUID thì lưu null. */
function toCorrelationUuid(value: string | undefined): string | null {
  return value !== undefined && UUID_PATTERN.test(value) ? value.toLowerCase() : null;
}

export interface AuditEntry {
  readonly actorId: string;
  readonly actorRole: string;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly reason?: string;
  /** Chỉ ID và trạng thái cần cho kiểm toán; không đưa token, OTP hay PII dư thừa (Q5). */
  readonly beforeData?: Prisma.InputJsonValue;
  readonly afterData?: Prisma.InputJsonValue;
  readonly correlationId?: string;
}

/**
 * Điểm ghi `audit_logs` duy nhất cho mã nghiệp vụ, chỉ gọi trong giao dịch nghiệp vụ. Gọi chung một chỗ để
 * T-028 (trigger chặn sửa/xóa, chuỗi băm chính thức) thay phần thân hàm này mà không đụng nơi gọi.
 * Tạm thời nối chuỗi SHA-256(prev_hash || nội dung) tuần tự theo khóa advisory như D06.
 */
export async function appendAuditLog(
  tx: Prisma.TransactionClient,
  entry: AuditEntry,
  now: Date,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${AUDIT_CHAIN_LOCK}, 0))`;
  const last = await tx.auditLog.findFirst({
    orderBy: { id: "desc" },
    select: { rowHash: true },
  });
  const prevHash = last?.rowHash ?? GENESIS_HASH;
  const rowHash = createHash("sha256")
    .update(prevHash)
    .update(JSON.stringify([entry, now.toISOString()]))
    .digest("hex");
  await tx.auditLog.create({
    data: {
      actorId: entry.actorId,
      actorRole: entry.actorRole,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      reason: entry.reason ?? null,
      beforeData: entry.beforeData,
      afterData: entry.afterData,
      correlationId: toCorrelationUuid(entry.correlationId),
      createdAt: now,
      prevHash,
      rowHash,
    },
  });
}
