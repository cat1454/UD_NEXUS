// Điểm ghi audit của công bố kết quả. Bảng `audit_logs` có chuỗi băm; trigger chặn sửa/xóa và khóa
// tuần tự thuộc T-028. Tới khi T-028 xong, `writeAuditDirect` ghi trực tiếp trong cùng giao dịch;
// T-028 thay hàm này (hoặc truyền `audit` khác vào dịch vụ) mà không đụng logic công bố.
import { createHash } from "node:crypto";

import type { Prisma } from "@ud-nexus/db";

export type Tx = Prisma.TransactionClient;

export interface AuditEntry {
  readonly actorId: string | null;
  readonly actorRole: string;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  /** Chỉ ID, trạng thái, số đếm (QT12): không đưa dữ liệu cá nhân vào audit. */
  readonly afterData: Prisma.InputJsonObject;
  readonly correlationId?: string | null;
  readonly at: Date;
}

/** Phải ghi bằng chính `tx` được truyền vào để lỗi ở đây hoàn tác cả công bố. */
export type AuditWriter = (tx: Tx, entry: AuditEntry) => Promise<void>;

const GENESIS_HASH = "0".repeat(64);
const AUDIT_CHAIN_LOCK_KEY = 28;

export const writeAuditDirect: AuditWriter = async (tx, entry) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${AUDIT_CHAIN_LOCK_KEY})`;
  const last = await tx.auditLog.findFirst({
    orderBy: { id: "desc" },
    select: { rowHash: true },
  });
  const prevHash = last?.rowHash ?? GENESIS_HASH;
  const rowHash = createHash("sha256")
    .update(
      JSON.stringify([
        prevHash,
        entry.actorId,
        entry.actorRole,
        entry.action,
        entry.targetType,
        entry.targetId,
        entry.afterData,
        entry.at.toISOString(),
      ]),
    )
    .digest("hex");
  await tx.auditLog.create({
    data: {
      actorId: entry.actorId,
      actorRole: entry.actorRole,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      afterData: entry.afterData,
      correlationId: entry.correlationId ?? null,
      createdAt: entry.at,
      prevHash,
      rowHash,
    },
  });
};
